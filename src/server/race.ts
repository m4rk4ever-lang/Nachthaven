import { ARM_CLASSES, RACE, TUNING, type TuningPart } from "@/config/balance";
import type { Car, Challenge } from "@/generated/prisma/client";
import { carModel } from "@/game/cars";
import { formatMoney } from "@/game/format";
import { parseAmount } from "@/game/money";
import { between, chance } from "@/game/random";
import { carSpeed, raceChanceBp, tunePrice } from "@/game/race";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { logGame } from "./game-log";
import { post } from "./ledger";
import { assertFree } from "./timers";

type Input = { playerId: string; key: string };
const UUID = /^[0-9a-f-]{36}$/i;

/** Een auto van jou, in dit land, die niet al ergens voor is ingezet. */
export async function usableCar(tx: Tx, playerId: string, country: string, carId: string, ignore?: string): Promise<Car> {
  const car = UUID.test(carId) ? await tx.car.findFirst({ where: { id: carId, playerId } }) : null;
  if (!car) throw new GameError("Kies een auto uit je garage.");
  if (car.country !== country) throw new GameError(`Deze auto staat in ${car.country}.`);
  await assertCarFree(tx, playerId, carId, ignore);
  return car;
}
export async function assertCarFree(tx: Tx, playerId: string, carId: string, ignore?: string) {
  if (await tx.listing.findUnique({ where: { carId } })) throw new GameError("Deze auto staat te koop op de marktplaats.");
  if (await tx.challenge.findFirst({ where: { creatorId: playerId, carId, id: ignore ? { not: ignore } : undefined } })) throw new GameError("Deze auto staat ingezet bij een uitdaging.");
}
const damageCar = async (tx: Tx, ctx: Ctx, car: Car) =>
  tx.car.update({ where: { id: car.id }, data: { damage: Math.min(99, car.damage + between(ctx.rng, RACE.damage.min, RACE.damage.max)) } });

export async function tuneCar(ctx: Ctx, { playerId, key, carId, part }: Input & { carId: string; part: string }): Promise<ActionResult> {
  if (!Object.hasOwn(TUNING, part)) throw new GameError("Dit kun je niet tunen.");
  const id = part as TuningPart;
  return runPlayerAction(ctx, { playerId, key, action: "tune" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const car = await usableCar(tx, playerId, player.country, carId);
    if (car[id] >= TUNING[id].max) throw new GameError(`${TUNING[id].name}: dit is al het maximum.`);
    const cost = tunePrice(carModel(car.modelId)!.price, id, car[id]);
    await post(tx, now, "TUNEN", [
      { account: { playerId, kind: "CASH" }, amount: -cost },
      { account: { system: "PUT_TUNEN" }, amount: cost },
    ], TUNING[id].name);
    const tuned = await tx.car.update({ where: { id: car.id }, data: { [id]: { increment: 1 } } });
    return { tone: "goed", message: `${TUNING[id].name} niveau ${tuned[id]}. Snelheid is nu ${carSpeed(tuned)}.` };
  });
}

/** Straatrace tegen het huis: 50% kans, dubbel of niets. */
export async function streetRace(ctx: Ctx, { playerId, key, carId, amount: raw }: Input & { carId: string; amount: string }): Promise<ActionResult> {
  const stake = stakeOf(raw);
  return runPlayerAction(ctx, { playerId, key, action: "streetRace" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const car = await usableCar(tx, playerId, player.country, carId);
    if ((await tx.account.findUniqueOrThrow({ where: { playerId_kind: { playerId, kind: "CASH" } } })).balance < stake) throw new GameError("Je hebt niet genoeg contant geld.");
    const won = chance(ctx.rng, RACE.streetChanceBp);
    await post(tx, now, "STRAATRACE", [
      { account: { playerId, kind: "CASH" }, amount: won ? stake : -stake },
      { account: { system: won ? "BRON_CASINO" : "PUT_CASINO" }, amount: won ? -stake : stake },
    ]);
    await damageCar(tx, ctx, car);
    return won ? { tone: "goed", message: `Gewonnen. Je krijgt ${formatMoney(stake)}.` } : { tone: "slecht", message: `Verloren. Je bent ${formatMoney(stake)} kwijt.` };
  });
}
function stakeOf(raw: string): bigint {
  const stake = parseAmount(raw);
  if (!stake || stake < RACE.minStake || stake > RACE.maxStake) throw new GameError(`Zet ${formatMoney(RACE.minStake)} tot ${formatMoney(RACE.maxStake)} in.`);
  return stake;
}

/** Zet een uitdaging open. Geld gaat meteen in bewaring, een auto blijft in de garage maar is geblokkeerd. */
export async function challenge(
  ctx: Ctx,
  { playerId, key, kind, amount: raw, carId, forCar }: Input & { kind: "ARM" | "RACE"; amount: string; carId: string; forCar: boolean },
): Promise<ActionResult> {
  const stake = kind === "ARM" ? ARM_CLASSES[Number(raw)] : forCar ? 0n : stakeOf(raw);
  if (stake === undefined) throw new GameError("Kies een klasse.");
  return runPlayerAction(ctx, { playerId, key, action: "challenge" }, async (tx, player, now) => {
    if ((await tx.challenge.count({ where: { creatorId: playerId, kind } })) >= 3) throw new GameError("Je hebt al drie uitdagingen openstaan.");
    const car = kind === "RACE" ? await usableCar(tx, playerId, player.country, carId) : null;
    if (stake > 0n) {
      await post(tx, now, "UITDAGING_INZET", [
        { account: { playerId, kind: "CASH" }, amount: -stake },
        { account: { system: "KLUIS_UITDAGING" }, amount: stake },
      ]);
    }
    await tx.challenge.create({ data: { kind, creatorId: playerId, stake, forCar: kind === "RACE" && forCar, carId: car?.id ?? null, createdAt: now } });
    return { tone: "goed", message: "Je uitdaging staat open. Wie neemt hem aan?" };
  });
}

const refund = async (tx: Tx, now: Date, c: Challenge) => {
  if (c.stake > 0n) {
    await post(tx, now, "UITDAGING_TERUG", [
      { account: { system: "KLUIS_UITDAGING" }, amount: -c.stake },
      { account: { playerId: c.creatorId, kind: "CASH" }, amount: c.stake },
    ]);
  }
  await tx.challenge.delete({ where: { id: c.id } });
};
const find = (id: string) => (UUID.test(id) ? db.challenge.findUnique({ where: { id } }) : null);

export async function withdraw(ctx: Ctx, { playerId, key, id }: Input & { id: string }): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "challenge:withdraw" }, async (tx, _player, now) => {
    const c = UUID.test(id) ? await tx.challenge.findFirst({ where: { id, creatorId: playerId } }) : null;
    if (!c) throw new GameError("Deze uitdaging staat niet meer open.");
    await refund(tx, now, c);
    return { tone: "neutraal", message: "Uitdaging ingetrokken." };
  });
}

export async function accept(ctx: Ctx, { playerId, key, id, carId }: Input & { id: string; carId: string }): Promise<ActionResult> {
  const found = await find(id);
  if (!found) throw new GameError("Deze uitdaging staat niet meer open.");
  if (found.creatorId === playerId) throw new GameError("Je kunt je eigen uitdaging niet aannemen.");
  // De maker is gelockt, dus twee spelers kunnen dezelfde uitdaging niet allebei aannemen.
  return runPlayerAction(ctx, { playerId, others: [found.creatorId], key, action: "challenge:accept" }, async (tx, player, now, players) => {
    const c = await tx.challenge.findUnique({ where: { id } });
    if (!c) throw new GameError("Deze uitdaging staat niet meer open.");
    const creator = players.get(c.creatorId)!;
    let won: boolean;
    let detail = "";
    if (c.kind === "RACE") {
      const theirs = await tx.car.findFirst({ where: { id: c.carId!, playerId: creator.id } });
      if (!theirs) throw new GameError("De auto van de ander is er niet meer.");
      const mine = await usableCar(tx, playerId, player.country, carId);
      won = chance(ctx.rng, raceChanceBp(carSpeed(mine), carSpeed(theirs)));
      detail = `${carModel(mine.modelId)!.name} tegen ${carModel(theirs.modelId)!.name}. `;
      await damageCar(tx, ctx, mine);
      await damageCar(tx, ctx, theirs);
      if (c.forCar) {
        const lost = won ? theirs : mine;
        // Eerst loskoppelen van de uitdaging, dan van eigenaar wisselen.
        await tx.challenge.delete({ where: { id } });
        await tx.car.update({ where: { id: lost.id }, data: { playerId: won ? playerId : creator.id } });
        detail += `De winnaar krijgt de ${carModel(lost.modelId)!.name}. `;
      }
    } else won = chance(ctx.rng, 5_000);
    if (c.stake > 0n) {
      await post(tx, now, c.kind === "ARM" ? "HANDJEDRUK" : "RACE", [
        { account: { playerId, kind: "CASH" }, amount: won ? c.stake : -c.stake },
        { account: { system: "KLUIS_UITDAGING" }, amount: -c.stake },
        ...(won ? [] : [{ account: { playerId: creator.id, kind: "CASH" as const }, amount: c.stake * 2n }]),
      ]);
    }
    if (!c.forCar) await tx.challenge.delete({ where: { id } });
    const [first, second] = won ? [player, creator] : [creator, player];
    const price = c.stake > 0n ? ` om ${formatMoney(c.stake)}` : " om de auto";
    await logGame(tx, c.kind === "ARM" ? "HANDJEDRUK" : "RACE", `${first.name} wint van ${second.name}${price}`, now);
    return { tone: won ? "goed" : "slecht", message: `${detail}${won ? "Gewonnen" : "Verloren"} van ${creator.name}${price}.` };
  });
}

/** Geeft inzetten terug van uitdagingen die te lang openstaan. */
export async function expireChallenges(tx: Tx, before: Date, now: Date) {
  const old = await tx.challenge.findMany({ where: { createdAt: { lt: before } }, take: 200 });
  if (old.length === 0) return;
  await tx.$queryRaw`SELECT "id" FROM "Player" WHERE "id" = ANY(${[...new Set(old.map((c) => c.creatorId))]}::uuid[]) ORDER BY "id" FOR UPDATE`;
  for (const c of old) if (await tx.challenge.findUnique({ where: { id: c.id } })) await refund(tx, now, c);
}
