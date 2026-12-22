import { LAND, MAP, PROPERTY, SHOP } from "@/config/balance";
import { Prisma } from "@/generated/prisma/client";
import { buildingOf, landChanceBp, landPending, materialOf, propertyOf, spotChanceBp, spotIncome } from "@/game/estate";
import { formatDuration, formatMoney, formatNumber } from "@/game/format";
import { between, chance } from "@/game/random";
import { runPlayerAction, type ActionResult } from "./action";
import { countOrThrow } from "./combat";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { logGame } from "./game-log";
import { changeItem } from "./items";
import { post, type SystemAccount } from "./ledger";
import { assertFree, assertNotHidden, useCooldown } from "./timers";

type Input = { playerId: string; key: string };
const HOUR = 3_600_000;
const good = (message: string): ActionResult => ({ tone: "goed", message });
const later = (now: Date, hours: number) => new Date(now.getTime() + hours * HOUR);
const pay = (tx: Tx, now: Date, playerId: string, reason: string, to: SystemAccount, amount: bigint, memo = "") =>
  post(tx, now, reason, [{ account: { playerId, kind: "CASH" }, amount: -amount }, { account: { system: to }, amount }], memo);
const earn = async (tx: Tx, now: Date, playerId: string, reason: string, from: SystemAccount, amount: bigint, memo = "") => {
  if (amount > 0n) await post(tx, now, reason, [{ account: { system: from }, amount: -amount }, { account: { playerId, kind: "CASH" }, amount }], memo);
};

// --- Eigendommen --------------------------------------------------------------

export async function buyMaterial(ctx: Ctx, { playerId, key, id, amount: raw }: Input & { id: string; amount: string }): Promise<ActionResult> {
  const material = materialOf(id);
  const amount = countOrThrow(raw);
  if (!material || amount > SHOP.maxPerPurchase) throw new GameError(`Kies 1 tot ${formatNumber(SHOP.maxPerPurchase)} voorwerpen.`);
  return runPlayerAction(ctx, { playerId, key, action: "material" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const cost = material.price * BigInt(amount);
    await pay(tx, now, playerId, "VOORWERPEN", "PUT_EIGENDOM", cost, `${amount}x ${material.name}`);
    await changeItem(tx, playerId, id, amount);
    return good(`${formatNumber(amount)}x ${material.name.toLowerCase()} gekocht voor ${formatMoney(cost)}.`);
  });
}

export async function buyProperty(ctx: Ctx, { playerId, key, kind }: Input & { kind: string }): Promise<ActionResult> {
  const property = propertyOf(kind);
  if (!property) throw new GameError("Dit eigendom bestaat niet.");
  return runPlayerAction(ctx, { playerId, key, action: "property:buy" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    if (await tx.property.findUnique({ where: { playerId_kind: { playerId, kind } } })) throw new GameError("Dit eigendom heb je al.");
    await pay(tx, now, playerId, "EIGENDOM_GEKOCHT", "PUT_EIGENDOM", property.price, property.name);
    await tx.property.create({ data: { playerId, kind, readyAt: later(now, PROPERTY.upgradeHours) } });
    return good(`${property.name} gekocht. Over ${PROPERTY.upgradeHours} uur kun je upgraden.`);
  });
}

/** Bij level 4 wordt het eigendom vanzelf verkocht en begint het opnieuw op level 0. */
export async function upgradeProperty(ctx: Ctx, { playerId, key, kind }: Input & { kind: string }): Promise<ActionResult> {
  const property = propertyOf(kind);
  if (!property) throw new GameError("Dit eigendom bestaat niet.");
  return runPlayerAction(ctx, { playerId, key, action: "property:upgrade" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const id = { playerId_kind: { playerId, kind } };
    const mine = await tx.property.findUnique({ where: id });
    if (!mine) throw new GameError("Dit eigendom heb je niet.");
    if (mine.readyAt > now) throw new GameError(`Upgraden kan weer over ${formatDuration((mine.readyAt.getTime() - now.getTime()) / 1_000)}.`);
    const material = materialOf(property.material)!;
    const have = (await tx.item.findUnique({ where: { playerId_itemId: { playerId, itemId: material.id } } }))?.quantity ?? 0;
    if (have < PROPERTY.itemsPerLevel) throw new GameError(`Je hebt ${PROPERTY.itemsPerLevel}x ${material.name.toLowerCase()} nodig. Je hebt er ${have}.`);
    await changeItem(tx, playerId, material.id, -PROPERTY.itemsPerLevel);
    const level = mine.level + 1;
    const readyAt = later(now, PROPERTY.upgradeHours);
    if (level < PROPERTY.maxLevel) {
      await tx.property.update({ where: id, data: { level, readyAt } });
      return good(`${property.name} is nu level ${level}.`);
    }
    await tx.property.update({ where: id, data: { level: 0, readyAt, sold: { increment: 1 } } });
    await earn(tx, now, playerId, "EIGENDOM_VERKOCHT", "BRON_EIGENDOM", property.reward, property.name);
    await tx.player.update({ where: { id: playerId }, data: { rankPoints: { increment: PROPERTY.rankPoints } } });
    return good(`${property.name} haalde level ${PROPERTY.maxLevel} en is verkocht. Je krijgt ${formatMoney(property.reward)}. Je begint weer op level 0.`);
  });
}

// --- Plattegrond ----------------------------------------------------------------

const spotKey = (country: string, number: number) => ({ country_number: { country, number } });
function spotNumber(raw: string): number {
  const n = /^\d{1,3}$/.test(raw) ? Number(raw) : -1;
  if (n < 0 || n >= MAP.columns * MAP.rows) throw new GameError("Deze spot bestaat niet.");
  return n;
}

export async function buySpot(ctx: Ctx, { playerId, key, number: raw }: Input & { number: string }): Promise<ActionResult> {
  const number = spotNumber(raw);
  try {
    return await runPlayerAction(ctx, { playerId, key, action: "spot:buy" }, async (tx, player, now) => {
      await assertFree(tx, playerId, now);
      if ((await tx.spot.count({ where: { ownerId: playerId } })) >= MAP.maxSpots) throw new GameError(`Je hebt al ${MAP.maxSpots} spots.`);
      await pay(tx, now, playerId, "SPOT_GEKOCHT", "PUT_GROND", MAP.price, `${player.country}, spot ${number + 1}`);
      const data = { ownerId: playerId, building: 0, settledAt: now, protectedUntil: later(now, MAP.protectionHours) };
      const { count } = await tx.spot.updateMany({ where: { country: player.country, number, ownerId: null }, data });
      if (count === 0) {
        if (await tx.spot.findUnique({ where: spotKey(player.country, number) })) throw new GameError("Deze spot is al van iemand.");
        await tx.spot.create({ data: { country: player.country, number, ...data } });
      }
      return good(`Spot ${number + 1} is van jou. Zet er een gebouw op voor inkomsten.`);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new GameError("Deze spot is al van iemand.");
    throw error;
  }
}

async function settleSpots(tx: Tx, playerId: string, now: Date): Promise<bigint> {
  let total = 0n;
  for (const spot of await tx.spot.findMany({ where: { ownerId: playerId } })) {
    const { income, settledAt } = spotIncome(spot.building, spot.settledAt.getTime(), now.getTime());
    if (settledAt === spot.settledAt.getTime()) continue;
    total += income;
    await tx.spot.update({ where: spotKey(spot.country, spot.number), data: { settledAt: new Date(settledAt) } });
  }
  await earn(tx, now, playerId, "SPOTS", "BRON_GROND", total);
  return total;
}

export async function collectSpots(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "spot:collect" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const total = await settleSpots(tx, playerId, now);
    if (total === 0n) throw new GameError("Er is nog niets om op te halen.");
    return good(`${formatMoney(total)} opgehaald van je spots.`);
  });
}

export async function buildOnSpot(ctx: Ctx, { playerId, key, number: raw }: Input & { number: string }): Promise<ActionResult> {
  const number = spotNumber(raw);
  return runPlayerAction(ctx, { playerId, key, action: "spot:build" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const spot = await tx.spot.findFirst({ where: { country: player.country, number, ownerId: playerId } });
    if (!spot) throw new GameError("Deze spot is niet van jou.");
    const next = MAP.buildings[spot.building + 1];
    if (!next) throw new GameError("Hier staat al het hoogste gebouw.");
    await settleSpots(tx, playerId, now);
    await pay(tx, now, playerId, "SPOT_GEBOUWD", "PUT_GROND", next.price, next.name);
    await tx.spot.update({ where: spotKey(player.country, number), data: { building: spot.building + 1, settledAt: now } });
    return good(`${next.name} gebouwd. Levert ${formatMoney(next.income)} per uur op.`);
  });
}

export async function attackSpot(ctx: Ctx, { playerId, key, number: raw }: Input & { number: string }): Promise<ActionResult> {
  const number = spotNumber(raw);
  const { country } = await db.player.findUniqueOrThrow({ where: { id: playerId } });
  const found = await db.spot.findUnique({ where: spotKey(country, number) });
  if (!found?.ownerId) throw new GameError("Deze spot is van niemand. Je kunt hem gewoon kopen.");
  if (found.ownerId === playerId) throw new GameError("Deze spot is al van jou.");
  const ownerId = found.ownerId;
  return runPlayerAction(ctx, { playerId, others: [ownerId], key, action: "spot:attack" }, async (tx, player, now, players) => {
    await assertFree(tx, playerId, now);
    assertNotHidden(player, now);
    const spot = await tx.spot.findUnique({ where: spotKey(country, number) });
    if (spot?.ownerId !== ownerId || player.country !== country) throw new GameError("Er veranderde net iets. Probeer het opnieuw.");
    const owner = players.get(ownerId)!;
    if (spot.protectedUntil && spot.protectedUntil > now) throw new GameError("Deze spot is nog beschermd.");
    if (owner.newcomerUntil && owner.newcomerUntil > now) throw new GameError(`${owner.name} is nog beschermd als nieuwkomer.`);
    if ((await tx.spot.count({ where: { ownerId: playerId } })) >= MAP.maxSpots) throw new GameError(`Je hebt al ${MAP.maxSpots} spots.`);
    if (player.bullets < MAP.attackBullets) throw new GameError(`Je hebt ${MAP.attackBullets} kogels nodig.`);
    await useCooldown(tx, playerId, "spotAttack", now);
    await tx.player.update({ where: { id: playerId }, data: { bullets: { decrement: MAP.attackBullets }, newcomerUntil: null } });
    if (!chance(ctx.rng, spotChanceBp(player.power, owner.power))) return { tone: "slecht", message: `De mannen van ${owner.name} slaan je aanval af.` };
    // De oude eigenaar krijgt nog wat er klaarstond. Het gebouw loopt één niveau schade op.
    await settleSpots(tx, ownerId, now);
    const building = Math.max(0, spot.building - 1);
    await tx.spot.update({ where: spotKey(country, number), data: { ownerId: playerId, building, settledAt: now, protectedUntil: later(now, MAP.protectionHours) } });
    await tx.player.update({ where: { id: playerId }, data: { rankPoints: { increment: MAP.rankPoints } } });
    await logGame(tx, "SPOT", `${player.name} verovert spot ${number + 1} in ${country} van ${owner.name}`, now);
    return good(`Gelukt. Spot ${number + 1} is nu van jou, met: ${buildingOf(building).name.toLowerCase()}.`);
  });
}

// --- Landowner -------------------------------------------------------------------

export async function buyLand(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  try {
    return await runPlayerAction(ctx, { playerId, key, action: "land:buy" }, async (tx, player, now) => {
      await assertFree(tx, playerId, now);
      if (await tx.land.findFirst({ where: { ownerId: playerId } })) throw new GameError("Je bent al landowner. Eén land per speler.");
      await post(tx, now, "LAND_GEKOCHT", [
        { account: { playerId, kind: "BANK" }, amount: -LAND.price },
        { account: { system: "PUT_LAND" }, amount: LAND.price },
      ], player.country);
      const data = { ownerId: playerId, pending: 0n, settledAt: now };
      const { count } = await tx.land.updateMany({ where: { country: player.country, ownerId: null }, data });
      if (count === 0) {
        if (await tx.land.findUnique({ where: { country: player.country } })) throw new GameError("Dit land heeft al een landowner.");
        await tx.land.create({ data: { country: player.country, ...data } });
      }
      await logGame(tx, "SPOT", `${player.name} is nu landowner van ${player.country}`, now);
      return good(`Je bent landowner van ${player.country}. Je kunt nu ook een privévliegtuig kopen.`);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new GameError("Dit land heeft al een landowner.");
    throw error;
  }
}

export async function collectLand(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "land:collect" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const land = await tx.land.findFirst({ where: { ownerId: playerId } });
    if (!land) throw new GameError("Je bent geen landowner.");
    const { pending, settledAt } = landPending(land.pending, land.settledAt.getTime(), now.getTime());
    if (pending === 0n) throw new GameError("Er is nog niets om op te halen.");
    await tx.land.update({ where: { country: land.country }, data: { pending: 0n, settledAt: new Date(settledAt) } });
    await earn(tx, now, playerId, "LAND", "BRON_LAND", pending, land.country);
    return good(`${formatMoney(pending)} opgehaald uit ${land.country}.`);
  });
}

export async function buyJet(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "land:jet" }, async (tx, _player, now) => {
    if (!(await tx.land.findFirst({ where: { ownerId: playerId } }))) throw new GameError("Alleen een landowner kan een privévliegtuig kopen.");
    if (await tx.item.findFirst({ where: { playerId, itemId: LAND.jet.id, quantity: { gt: 0 } } })) throw new GameError("Je hebt al een privévliegtuig.");
    await pay(tx, now, playerId, "AANKOOP", "PUT_LAND", LAND.jet.price, LAND.jet.name);
    await changeItem(tx, playerId, LAND.jet.id, 1);
    return good(`Privévliegtuig gekocht. Je reist nu elke ${LAND.jet.travelSeconds / 60} minuten.`);
  });
}

export async function robLand(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  const { country } = await db.player.findUniqueOrThrow({ where: { id: playerId } });
  const found = await db.land.findUnique({ where: { country } });
  if (!found?.ownerId) throw new GameError("Dit land heeft geen landowner.");
  if (found.ownerId === playerId) throw new GameError("Je kunt jezelf niet overvallen.");
  const ownerId = found.ownerId;
  return runPlayerAction(ctx, { playerId, others: [ownerId], key, action: "land:rob" }, async (tx, player, now, players) => {
    await assertFree(tx, playerId, now);
    assertNotHidden(player, now);
    const land = await tx.land.findUnique({ where: { country } });
    if (land?.ownerId !== ownerId || player.country !== country) throw new GameError("Er veranderde net iets. Probeer het opnieuw.");
    const rules = LAND.robbery;
    const owner = players.get(ownerId)!;
    const { pending, settledAt } = landPending(land.pending, land.settledAt.getTime(), now.getTime());
    if (pending === 0n) throw new GameError("Er valt nu niets te halen.");
    if (player.bullets < rules.bullets) throw new GameError(`Je hebt ${rules.bullets} kogels nodig.`);
    await useCooldown(tx, playerId, "landownerRobbery", now);
    await tx.player.update({ where: { id: playerId }, data: { bullets: { decrement: rules.bullets }, newcomerUntil: null } });
    if (!chance(ctx.rng, landChanceBp(player.power, owner.power))) {
      const seconds = between(ctx.rng, rules.jailSeconds.min, rules.jailSeconds.max);
      await tx.jailStay.create({ data: { playerId, reason: "Landowner-overval", startedAt: now, until: new Date(now.getTime() + seconds * 1_000) } });
      return { tone: "slecht", message: `Mislukt. De bewaking van ${owner.name} houdt je ${formatDuration(seconds)} vast.` };
    }
    const loot = (pending * BigInt(between(ctx.rng, rules.lootBp.min, rules.lootBp.max))) / 10_000n;
    await tx.land.update({ where: { country }, data: { pending: pending - loot, settledAt: new Date(settledAt) } });
    await earn(tx, now, playerId, "LANDOWNER_OVERVAL", "BRON_LAND", loot, owner.name);
    await tx.player.update({ where: { id: playerId }, data: { rankPoints: { increment: rules.rankPoints } } });
    await logGame(tx, "SPOT", `${player.name} overvalt landowner ${owner.name}: ${formatMoney(loot)}`, now);
    return good(`Gelukt. Je haalt ${formatMoney(loot)} weg bij ${owner.name}.`);
  });
}

export const spotCount = (tx: Tx, playerId: string) => tx.spot.count({ where: { ownerId: playerId } });
/** Bij overlijden: alles wat van de speler was, is weer vrij. */
export async function loseEstate(tx: Tx, playerId: string) {
  await tx.property.deleteMany({ where: { playerId } });
  await tx.spot.updateMany({ where: { ownerId: playerId }, data: { ownerId: null, building: 0, protectedUntil: null } });
  await tx.land.updateMany({ where: { ownerId: playerId }, data: { ownerId: null, pending: 0n } });
}
/** Voor het hoofdkwartier. */
export async function estateOf(playerId: string) {
  const [spots, land, properties] = await Promise.all([
    db.spot.findMany({ where: { ownerId: playerId } }),
    db.land.count({ where: { ownerId: playerId } }),
    db.property.count({ where: { playerId } }),
  ]);
  return { spots: spots.length, properties, estate: spots.reduce((n, s) => n + buildingOf(s.building).income, LAND.incomePerHour * BigInt(land)) };
}
