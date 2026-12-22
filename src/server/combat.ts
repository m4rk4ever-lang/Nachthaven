import { ATTACK, COUNTRIES, DETECTIVE, FACTORY, MURDER, POLICE, PROTECTION, RANGE } from "@/config/balance";
import type { Player } from "@/generated/prisma/client";
import {
  attackChanceBp, bulletsNeeded, divideEstate, lootOf, murderPointsFor, policeChanceBp, protectionSeconds, rankAllowsMurder, woundedHealth,
} from "@/game/combat";
import { formatMoney, formatNumber } from "@/game/format";
import { between, betweenMoney, chance } from "@/game/random";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { loseEstate, spotCount } from "./estate";
import { loseTrade } from "./market";
import { post, type Posting } from "./ledger";
import { assertFree, assertNotHidden, useCooldown } from "./timers";

type Input = { playerId: string; key: string };
const after = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1_000);
const active = (until: Date | null, now: Date) => until !== null && until > now;

/** Een heel getal van 1 tot 10 miljoen. */
export function countOrThrow(raw: string): number {
  const text = raw.trim().replaceAll(".", "");
  if (!/^[1-9]\d{0,7}$/.test(text) || Number(text) > 10_000_000) throw new GameError("Vul een aantal in, hoger dan nul.");
  return Number(text);
}
export async function findTarget(name: string, playerId: string): Promise<Player> {
  const target = await db.player.findUnique({ where: { nameKey: name.trim().toLowerCase() } });
  if (!target) throw new GameError("Deze speler bestaat niet.");
  if (target.id === playerId) throw new GameError("Kies een andere speler.");
  return target;
}
async function takeBullets(tx: Tx, player: Player, count: number) {
  if (player.bullets < count) throw new GameError(`Je hebt ${formatNumber(count)} kogels nodig. Je hebt er ${formatNumber(player.bullets)}.`);
  await tx.player.update({ where: { id: player.id }, data: { bullets: { decrement: count } } });
}
const cashOf = async (tx: Tx, playerId: string, kind: "CASH" | "BANK" = "CASH") =>
  (await tx.account.findUniqueOrThrow({ where: { playerId_kind: { playerId, kind } } })).balance;

export async function attack(ctx: Ctx, { playerId, key, targetName }: Input & { targetName: string }): Promise<ActionResult> {
  const { id: targetId } = await findTarget(targetName, playerId);
  return runPlayerAction(ctx, { playerId, others: [targetId], key, action: "attack" }, async (tx, player, now, players) => {
    const target = players.get(targetId)!;
    await assertFree(tx, playerId, now);
    assertNotHidden(player, now);
    if (target.power >= player.power) throw new GameError(`${target.name} staat niet onder je op de powerlijst.`);
    if (active(target.newcomerUntil, now)) throw new GameError(`${target.name} is nog beschermd als nieuwkomer.`);
    if (active(target.protectedUntil, now)) throw new GameError(`${target.name} heeft bescherming.`);
    if (active(target.hiddenUntil, now)) throw new GameError(`${target.name} is ondergedoken.`);
    await useCooldown(tx, playerId, "attack", now);
    // Wie aanvalt, is geen nieuwkomer meer.
    await tx.player.update({ where: { id: playerId }, data: { newcomerUntil: null } });

    const success = chance(ctx.rng, attackChanceBp(player.power, target.power));
    const loot = success ? lootOf(await cashOf(tx, targetId), between(ctx.rng, ATTACK.lootBp.min, ATTACK.lootBp.max)) : 0n;
    await tx.combatLog.create({ data: { kind: "ATTACK", attackerId: playerId, targetId, success, amount: loot, createdAt: now } });
    if (!success) {
      const damage = between(ctx.rng, ATTACK.failDamage.min, ATTACK.failDamage.max);
      await tx.player.update({ where: { id: playerId }, data: { health: Math.max(1, player.health - damage) } });
      return { tone: "slecht", message: `${target.name} slaat je aanval af. Je verliest ${damage}% gezondheid.` };
    }
    if (loot > 0n) {
      await post(tx, now, "ATTACK", [
        { account: { playerId: targetId, kind: "CASH" }, amount: -loot },
        { account: { playerId, kind: "CASH" }, amount: loot },
      ], `${player.name} valt ${target.name} aan`);
    }
    // 30 minuten, of 45 bij meer dan 5 spots.
    await tx.player.update({ where: { id: targetId }, data: { protectedUntil: after(now, protectionSeconds(await spotCount(tx, targetId))) } });
    await tx.player.update({ where: { id: playerId }, data: { rankPoints: { increment: ATTACK.rankPoints } } });
    return { tone: "goed", message: loot > 0n ? `Gelukt. Je steelt ${formatMoney(loot)} van ${target.name}.` : `Gelukt, maar ${target.name} had geen contant geld.` };
  });
}

export async function murder(ctx: Ctx, { playerId, key, targetName, bullets: raw }: Input & { targetName: string; bullets: string }): Promise<ActionResult> {
  const bullets = countOrThrow(raw);
  const found = await findTarget(targetName, playerId);
  const targetId = found.id;
  // De erfgenaam moet ook gelockt zijn. Daarom vooraf bepalen en na de lock opnieuw controleren.
  const others = [targetId, ...(found.heirId ? [found.heirId] : [])];
  return runPlayerAction(ctx, { playerId, others, key, action: "murder" }, async (tx, player, now, players) => {
    const target = players.get(targetId)!;
    if (target.heirId !== found.heirId) throw new GameError("Er veranderde net iets. Probeer het opnieuw.");
    await assertFree(tx, playerId, now);
    assertNotHidden(player, now);
    const { role } = await tx.user.findUniqueOrThrow({ where: { id: target.userId } });
    if (role === "ADMIN") throw new GameError("Op beheerders kun je niet schieten.");
    if (!rankAllowsMurder(player.rankPoints, target.rankPoints)) throw new GameError(`${target.name} staat twee of meer rangen boven je.`);
    if (active(target.newcomerUntil, now)) throw new GameError(`${target.name} is nog beschermd als nieuwkomer.`);
    if (active(target.hiddenUntil, now) || target.country !== player.country) throw new GameError(`Je kunt ${target.name} hier niet vinden.`);
    await useCooldown(tx, playerId, "shoot", now);
    await takeBullets(tx, player, bullets);
    await tx.player.update({ where: { id: playerId }, data: { newcomerUntil: null } });

    const needed = bulletsNeeded(target, player);
    if (bullets < needed) {
      const health = woundedHealth(target.health, bullets, needed);
      await tx.player.update({ where: { id: targetId }, data: { health } });
      await tx.combatLog.create({ data: { kind: "MURDER", attackerId: playerId, targetId, success: false, bullets, createdAt: now } });
      return { tone: "slecht", message: `Niet genoeg kogels. ${target.name} leeft nog en heeft ${health}% gezondheid.` };
    }

    const loot = await die(tx, now, player, target);
    const bounty = await claimBounties(tx, now, playerId, targetId);
    await tx.combatLog.create({ data: { kind: "MURDER", attackerId: playerId, targetId, success: true, amount: loot, bullets, createdAt: now } });
    await tx.player.update({
      where: { id: playerId },
      data: { rankPoints: { increment: MURDER.rankPoints }, murderPoints: { increment: murderPointsFor(target.rankPoints) } },
    });
    const extra = bounty > 0n ? ` Premie: ${formatMoney(bounty)}.` : "";
    return { tone: "goed", message: `${target.name} is dood. Je krijgt ${formatMoney(loot)}.${extra}` };
  });
}

/** Behoudt power, pimpinkomsten, vrienden en account. De rest gaat verloren. */
async function die(tx: Tx, now: Date, killer: Player, target: Player): Promise<bigint> {
  const [cash, bank] = [await cashOf(tx, target.id), await cashOf(tx, target.id, "BANK")];
  const share = divideEstate(cash, bank, target.heirId !== null);
  const postings: Posting[] = [
    { account: { playerId: target.id, kind: "CASH" }, amount: -cash },
    { account: { playerId: target.id, kind: "BANK" }, amount: -bank },
    { account: { playerId: killer.id, kind: "CASH" }, amount: share.killer },
    { account: { system: "PUT_DOOD" }, amount: share.lost },
  ];
  if (target.heirId) postings.push({ account: { playerId: target.heirId, kind: "BANK" }, amount: share.heir });
  const real = postings.filter((p) => p.amount !== 0n);
  if (real.length > 0) await post(tx, now, "MOORD", real, target.name);

  await tx.crimeStat.deleteMany({ where: { playerId: target.id, crimeId: { not: "pimpen" } } });
  // Eerst het aanbod op de marktplaats, daarna pas de voorwerpen zelf.
  await loseTrade(tx, target.id);
  await loseEstate(tx, target.id);
  await tx.car.deleteMany({ where: { playerId: target.id } });
  await tx.item.deleteMany({ where: { playerId: target.id } });
  await tx.casinoObject.updateMany({ where: { ownerId: target.id }, data: { ownerId: null, profit: 0n } });
  await tx.cooldown.deleteMany({ where: { playerId: target.id } });
  await tx.jailStay.updateMany({ where: { playerId: target.id, until: { gt: now } }, data: { until: now } });
  await tx.player.update({
    where: { id: target.id },
    data: {
      rankPoints: 0, health: 100, bullets: 0, murderBp: 0, breakoutBp: 0, breakoutAt: null, home: "geen", guards: 0, country: COUNTRIES[0],
      deaths: { increment: 1 }, protectedUntil: null, hiddenUntil: null, newcomerUntil: after(now, PROTECTION.afterDeathHours * 3_600),
    },
  });
  return share.killer;
}

async function claimBounties(tx: Tx, now: Date, killerId: string, targetId: string): Promise<bigint> {
  const open = await tx.bounty.findMany({ where: { targetId, closedAt: null } });
  const total = open.reduce((sum, b) => sum + b.amount, 0n);
  if (total === 0n) return 0n;
  await tx.bounty.updateMany({ where: { id: { in: open.map((b) => b.id) } }, data: { closedAt: now } });
  await post(tx, now, "PREMIE", [
    { account: { system: "KLUIS_PREMIE" }, amount: -total },
    { account: { playerId: killerId, kind: "CASH" }, amount: total },
  ]);
  return total;
}

export async function hireDetective(ctx: Ctx, { playerId, key, targetName, hours: raw }: Input & { targetName: string; hours: string }): Promise<ActionResult> {
  const hours = DETECTIVE.hours.find((h) => String(h) === raw);
  if (!hours) throw new GameError("Kies 1 tot 4 uur.");
  const target = await findTarget(targetName, playerId);
  return runPlayerAction(ctx, { playerId, key, action: "detective" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const cost = DETECTIVE.pricePerHour * BigInt(hours);
    await post(tx, now, "DETECTIVE", [
      { account: { playerId, kind: "CASH" }, amount: -cost },
      { account: { system: "PUT_DETECTIVE" }, amount: cost },
    ], target.name);
    const search = between(ctx.rng, DETECTIVE.searchMinutes.min, DETECTIVE.searchMinutes.max) * 60;
    await tx.detectiveHire.create({
      data: { hirerId: playerId, targetId: target.id, createdAt: now, endsAt: after(now, hours * 3_600), foundAt: search <= hours * 3_600 ? after(now, search) : null },
    });
    return { tone: "goed", message: `De detective zoekt ${hours} uur naar ${target.name}. Vindt hij hem, dan volgt hij hem ${DETECTIVE.followHours} uur.` };
  });
}

/** Wat de opdrachtgever nu mag weten. Verraadt nooit vooraf of het doelwit wordt gevonden. */
export async function detectiveReports(playerId: string, now: Date) {
  const hires = await db.detectiveHire.findMany({
    where: { hirerId: playerId, endsAt: { gt: new Date(now.getTime() - DETECTIVE.followHours * 3_600_000) } },
    include: { target: { select: { name: true, country: true, hiddenUntil: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return hires.map(({ id, target, foundAt, endsAt }) => {
    const follows = foundAt && after(foundAt, DETECTIVE.followHours * 3_600);
    if (foundAt && foundAt <= now) {
      const hidden = active(target.hiddenUntil, now);
      return { id, name: target.name, state: follows! > now ? ("found" as const) : ("over" as const), until: follows!, country: follows! > now && !hidden ? target.country : null };
    }
    return { id, name: target.name, state: endsAt > now ? ("searching" as const) : ("failed" as const), until: endsAt, country: null };
  });
}

export async function practice(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "range" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    if (player.murderBp >= MURDER.maxExperienceBp) throw new GameError("Je moordervaring is al maximaal.");
    await useCooldown(tx, playerId, "range", now);
    await takeBullets(tx, player, RANGE.bullets);
    await post(tx, now, "SCHIETBAAN", [
      { account: { playerId, kind: "CASH" }, amount: -RANGE.price },
      { account: { system: "PUT_KOGELS" }, amount: RANGE.price },
    ]);
    const murderBp = Math.min(MURDER.maxExperienceBp, player.murderBp + RANGE.gainBp);
    await tx.player.update({ where: { id: playerId }, data: { murderBp } });
    return { tone: "goed", message: `Raak. Je moordervaring is nu ${murderBp / 100}%.` };
  });
}

export async function buyBullets(ctx: Ctx, { playerId, key, amount: raw }: Input & { amount: string }): Promise<ActionResult> {
  const amount = countOrThrow(raw);
  return runPlayerAction(ctx, { playerId, key, action: "bullets" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const { count } = await tx.bulletFactory.updateMany({ where: { country: player.country, stock: { gte: amount } }, data: { stock: { decrement: amount } } });
    if (count === 0) throw new GameError("Zoveel kogels liggen er niet in de fabriek.");
    const cost = FACTORY.price * BigInt(amount);
    await post(tx, now, "KOGELS", [
      { account: { playerId, kind: "CASH" }, amount: -cost },
      { account: { system: "PUT_KOGELS" }, amount: cost },
    ], `${amount} kogels`);
    await tx.player.update({ where: { id: playerId }, data: { bullets: { increment: amount } } });
    return { tone: "goed", message: `${formatNumber(amount)} kogels gekocht voor ${formatMoney(cost)}.` };
  });
}

export const policeRoundAt = (now: Date) => new Date(Math.floor(now.getTime() / (POLICE.roundSeconds * 1_000)) * POLICE.roundSeconds * 1_000);

export async function shootPolice(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "police" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    assertNotHidden(player, now);
    if (player.health < POLICE.minHealth) throw new GameError("Je bent te zwaar gewond. Ga eerst naar het ziekenhuis.");
    await takeBullets(tx, player, POLICE.bullets);
    const success = chance(ctx.rng, policeChanceBp(player.murderBp));
    const id = { roundAt: policeRoundAt(now), country: player.country };
    // Eén SQL-opdracht telt en begrenst, ook als spelers tegelijk schieten.
    const claimed = await tx.$executeRaw`
      INSERT INTO "PoliceRound" ("roundAt", "country", "killed") VALUES (${id.roundAt}, ${id.country}, ${success ? 1 : 0})
      ON CONFLICT ("roundAt", "country") DO UPDATE SET "killed" = "PoliceRound"."killed" + ${success ? 1 : 0}
      WHERE "PoliceRound"."killed" < ${POLICE.agents}`;
    if (claimed === 0) throw new GameError("Er zijn hier geen agenten meer. Elke 15 minuten komen er nieuwe.");
    const reward = success ? betweenMoney(ctx.rng, POLICE.reward.min, POLICE.reward.max) : 0n;
    await tx.combatLog.create({ data: { kind: "POLICE", attackerId: playerId, success, amount: reward, bullets: POLICE.bullets, createdAt: now } });
    if (!success) {
      const damage = between(ctx.rng, POLICE.damage.min, POLICE.damage.max);
      await tx.player.update({ where: { id: playerId }, data: { health: Math.max(1, player.health - damage) } });
      return { tone: "slecht", message: `De agent schiet terug. Je verliest ${damage}% gezondheid.` };
    }
    await post(tx, now, "POLITIE", [
      { account: { system: "BRON_POLITIE" }, amount: -reward },
      { account: { playerId, kind: "CASH" }, amount: reward },
    ]);
    await tx.player.update({ where: { id: playerId }, data: { rankPoints: { increment: POLICE.rankPoints } } });
    return { tone: "goed", message: `Raak. Je krijgt ${formatMoney(reward)}.` };
  });
}
