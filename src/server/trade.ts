import { COUNTRIES, GOODS, PIMP, SMUGGLE } from "@/config/balance";
import { formatDuration, formatMoney } from "@/game/format";
import { between } from "@/game/random";
import { pimpIncome, pimpLimit, pimpPerAction, roomFor, travelSeconds } from "@/game/trade";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { changeItem, ownedItems } from "./items";
import { post, type Posting } from "./ledger";
import { assertFree, assertNotHidden, useCooldown } from "./timers";

type Input = { playerId: string; key: string };
const HOUR = 3_600_000;
const hourOf = (time: Date) => new Date(Math.floor(time.getTime() / HOUR) * HOUR);

export async function travel(ctx: Ctx, { playerId, key, country }: Input & { country: string }): Promise<ActionResult> {
  if (!(COUNTRIES as readonly string[]).includes(country)) throw new GameError("Kies een land.");
  return runPlayerAction(ctx, { playerId, key, action: "travel" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    assertNotHidden(player, now);
    if (player.country === country) throw new GameError(`Je bent al in ${country}.`);
    const seconds = travelSeconds(await ownedItems(tx, playerId));
    await useCooldown(tx, playerId, "travel", now, seconds);
    await tx.player.update({ where: { id: playerId }, data: { country } });
    return { tone: "goed", message: `Je bent nu in ${country}. Je kunt over ${formatDuration(seconds)} weer reizen.` };
  });
}

/** Prijzen van dit uur. Het eerste verzoek in een uur legt ze vast, daarna zijn ze voor iedereen gelijk. */
export async function currentPrices(ctx: Ctx) {
  const hourAt = hourOf(ctx.now());
  const size = COUNTRIES.length * GOODS.length;
  let rows = await db.smugglePrice.findMany({ where: { hourAt } });
  if (rows.length < size) {
    await db.smugglePrice.createMany({
      data: COUNTRIES.flatMap((country) => GOODS.map((g) => ({ hourAt, country, goodId: g.id, price: BigInt(between(ctx.rng, g.min, g.max)) }))),
      skipDuplicates: true,
    });
    rows = await db.smugglePrice.findMany({ where: { hourAt } });
  }
  return (country: string, goodId: string) => rows.find((r) => r.country === country && r.goodId === goodId)!.price;
}

export async function smuggle(
  ctx: Ctx,
  { playerId, key, goodId, amount: raw, what }: Input & { goodId: string; amount: string; what: "buy" | "sell" },
): Promise<ActionResult> {
  const good = GOODS.find((g) => g.id === goodId);
  const amount = /^\d{1,4}$/.test(raw.trim()) ? Number(raw) : 0;
  if (!good) throw new GameError("Kies wat je wilt smokkelen.");
  if (amount < 1) throw new GameError("Vul een aantal in, hoger dan nul.");
  await currentPrices(ctx);
  return runPlayerAction(ctx, { playerId, key, action: `smuggle:${what}` }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const hourAt = hourOf(now);
    const row = await tx.smugglePrice.findUnique({ where: { hourAt_country_goodId: { hourAt, country: player.country, goodId } } });
    if (!row) throw new GameError("De prijzen zijn net veranderd. Probeer het opnieuw.");
    const total = row.price * BigInt(amount);
    const memo = `${amount} ${good.name}`;
    if (what === "buy") {
      const room = roomFor(good.kind, player.rankPoints, await ownedItems(tx, playerId));
      if (amount > room) throw new GameError(`Je kunt nog ${room} ${good.kind === "drink" ? "drank" : "drugs"} meenemen.`);
      await post(tx, now, "SMOKKEL_INKOOP", [
        { account: { playerId, kind: "CASH" }, amount: -total },
        { account: { system: "PUT_SMOKKEL" }, amount: total },
      ], memo);
      await changeItem(tx, playerId, goodId, amount);
      return { tone: "goed", message: `${memo} gekocht voor ${formatMoney(total)}.` };
    }
    await changeItem(tx, playerId, goodId, -amount);
    await post(tx, now, "SMOKKEL_VERKOOP", [
      { account: { system: "BRON_SMOKKEL" }, amount: -total },
      { account: { playerId, kind: "CASH" }, amount: total },
    ], memo);
    const counts = !player.smuggleHour || player.smuggleHour < hourAt;
    if (counts) {
      await tx.player.update({ where: { id: playerId }, data: { smuggleHour: hourAt, rankPoints: { increment: SMUGGLE.rankPointsPerHour } } });
    }
    return { tone: "goed", message: `${memo} verkocht voor ${formatMoney(total)}.${counts ? " Dit telt dit uur mee voor je rang." : ""}` };
  });
}

/** Betaalt alle hele uren uit. Altijd vóór een wijziging van de aantallen. */
async function settle(tx: Tx, playerId: string, now: Date) {
  const state = await tx.pimpState.upsert({ where: { playerId }, create: { playerId, settledAt: now }, update: {} });
  const { income, cost, settledAt } = pimpIncome(state.street, state.windows, state.settledAt.getTime(), now.getTime());
  if (income > 0n) {
    const postings: Posting[] = [
      { account: { system: "BRON_PIMPEN" }, amount: -income },
      { account: { playerId, kind: "CASH" }, amount: income - cost },
    ];
    if (cost > 0n) postings.push({ account: { system: "PUT_RAMEN" }, amount: cost });
    await post(tx, now, "PIMPEN", postings);
  }
  await tx.pimpState.update({ where: { playerId }, data: { settledAt: new Date(settledAt) } });
  return { ...state, net: income - cost };
}
const paid = (net: bigint) => (net > 0n ? ` Je ontvangt ${formatMoney(net)}.` : "");

export async function pimp(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "pimp" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const state = await settle(tx, playerId, now);
    const room = pimpLimit(player.rankPoints) - state.street - state.windows;
    if (room <= 0) throw new GameError("Je zit aan het maximum voor je rang.");
    await useCooldown(tx, playerId, "pimp", now);
    const perAction = pimpPerAction(player.rankPoints);
    const id = { playerId, crimeId: "pimpen" };
    await tx.crimeStat.upsert({
      where: { playerId_crimeId: id },
      create: { ...id, attempts: 1, successes: 1 },
      update: { attempts: { increment: 1 }, successes: { increment: 1 } },
    });
    const found = Math.min(room, between(ctx.rng, perAction.min, perAction.max));
    await tx.pimpState.update({ where: { playerId }, data: { street: { increment: found } } });
    await tx.player.update({ where: { id: playerId }, data: { rankPoints: { increment: PIMP.rankPoints } } });
    return { tone: "goed", message: `${found} ${found === 1 ? "persoon werkt" : "personen werken"} nu ook voor jou.${paid(state.net)}` };
  });
}

export async function placeWindows(ctx: Ctx, { playerId, key, windows: raw }: Input & { windows: string }): Promise<ActionResult> {
  if (!/^\d{1,5}$/.test(raw.trim())) throw new GameError("Vul een aantal in.");
  const windows = Number(raw);
  return runPlayerAction(ctx, { playerId, key, action: "windows" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const state = await settle(tx, playerId, now);
    const total = state.street + state.windows;
    if (windows > total) throw new GameError(`Er werken maar ${total} personen voor je.`);
    await tx.pimpState.update({ where: { playerId }, data: { windows, street: total - windows } });
    return { tone: "goed", message: `${windows} achter het raam, ${total - windows} op straat.${paid(state.net)}` };
  });
}

export async function collectPimpIncome(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "collect" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const { net } = await settle(tx, playerId, now);
    if (net <= 0n) throw new GameError("Er is nog geen heel uur voorbij.");
    return { tone: "goed", message: `${formatMoney(net)} opgehaald.` };
  });
}
