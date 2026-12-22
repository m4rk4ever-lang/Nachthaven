import { BOUNTY } from "@/config/balance";
import { bountyCost } from "@/game/combat";
import { formatMoney } from "@/game/format";
import { parseAmount } from "@/game/money";
import { runPlayerAction, type ActionResult } from "./action";
import { findTarget } from "./combat";
import type { Ctx } from "./context";
import { db } from "./db";
import { GameError } from "./errors";
import { post, type Posting } from "./ledger";
import { assertFree } from "./timers";

type Input = { playerId: string; key: string };

export async function placeBounty(
  ctx: Ctx,
  { playerId, key, targetName, amount: raw, anonymous }: Input & { targetName: string; amount: string; anonymous: boolean },
): Promise<ActionResult> {
  const amount = parseAmount(raw);
  if (!amount || amount < BOUNTY.min) throw new GameError(`Een premie is minimaal ${formatMoney(BOUNTY.min)}.`);
  const target = await findTarget(targetName, playerId);
  return runPlayerAction(ctx, { playerId, key, action: "bounty" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const { role } = await tx.user.findUniqueOrThrow({ where: { id: target.userId } });
    if (role === "ADMIN") throw new GameError("Op beheerders kun je geen premie zetten.");
    if (await tx.bounty.findFirst({ where: { placerId: playerId, targetId: target.id, closedAt: null } })) {
      throw new GameError(`Je hebt al een premie op ${target.name}.`);
    }
    const cost = bountyCost(amount, anonymous);
    const postings: Posting[] = [
      { account: { playerId, kind: "CASH" }, amount: -cost },
      { account: { system: "KLUIS_PREMIE" }, amount },
    ];
    if (cost > amount) postings.push({ account: { system: "PUT_PREMIE" }, amount: cost - amount });
    await post(tx, now, "PREMIE_GEPLAATST", postings, target.name);
    await tx.bounty.create({ data: { placerId: playerId, targetId: target.id, amount, anonymous, createdAt: now } });
    return { tone: "goed", message: `Premie van ${formatMoney(amount)} op ${target.name} geplaatst voor ${formatMoney(cost)}.` };
  });
}

async function openBounty(id: string) {
  const bounty = /^[0-9a-f-]{36}$/i.test(id) ? await db.bounty.findUnique({ where: { id }, include: { placer: { select: { name: true } } } }) : null;
  if (!bounty) throw new GameError("Deze premie bestaat niet meer.");
  return bounty;
}

/** Het doelwit betaalt 2x de premie. De plaatser krijgt zijn inleg terug op de bank. */
export async function buyOffBounty(ctx: Ctx, { playerId, key, id }: Input & { id: string }): Promise<ActionResult> {
  const { placerId, amount, targetId } = await openBounty(id);
  if (targetId !== playerId) throw new GameError("Je kunt alleen een premie op jezelf afkopen.");
  return runPlayerAction(ctx, { playerId, others: [placerId], key, action: "buyOff" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const { count } = await tx.bounty.updateMany({ where: { id, closedAt: null }, data: { closedAt: now } });
    if (count === 0) throw new GameError("Deze premie bestaat niet meer.");
    const cost = amount * BOUNTY.buyOffTimes;
    await post(tx, now, "PREMIE_AFGEKOCHT", [
      { account: { playerId, kind: "CASH" }, amount: -cost },
      { account: { system: "PUT_PREMIE" }, amount: cost },
      { account: { system: "KLUIS_PREMIE" }, amount: -amount },
      { account: { playerId: placerId, kind: "BANK" }, amount },
    ]);
    return { tone: "goed", message: `Premie afgekocht voor ${formatMoney(cost)}.` };
  });
}

export async function revealBounty(ctx: Ctx, { playerId, key, id }: Input & { id: string }): Promise<ActionResult> {
  const bounty = await openBounty(id);
  if (!bounty.anonymous) throw new GameError("Deze plaatser is al bekend.");
  return runPlayerAction(ctx, { playerId, key, action: "reveal" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const known = { bountyId_playerId: { bountyId: id, playerId } };
    if (await tx.bountyReveal.findUnique({ where: known })) throw new GameError("Je weet dit al.");
    const cost = bounty.amount * BOUNTY.revealTimes;
    await post(tx, now, "PREMIE_ACHTERHAALD", [
      { account: { playerId, kind: "CASH" }, amount: -cost },
      { account: { system: "PUT_PREMIE" }, amount: cost },
    ]);
    await tx.bountyReveal.create({ data: known.bountyId_playerId });
    return { tone: "goed", message: `De premie is geplaatst door ${bounty.placer.name}.` };
  });
}

/** De naam van een anonieme plaatser gaat alleen mee als de kijker hem mag weten. */
export async function openBounties(viewerId: string) {
  const rows = await db.bounty.findMany({
    where: { closedAt: null },
    include: { placer: { select: { name: true } }, target: { select: { name: true } }, reveals: { where: { playerId: viewerId } } },
    orderBy: { amount: "desc" },
    take: 100,
  });
  return rows.map((b) => ({
    id: b.id,
    target: b.target.name,
    onMe: b.targetId === viewerId,
    amount: b.amount,
    placer: !b.anonymous || b.placerId === viewerId || b.reveals.length > 0 ? b.placer.name : null,
  }));
}
