import { CAR_THEFT, DEFENSES, PLANES, SHOP, TOOLS, WEAPONS } from "@/config/balance";
import { bestTool, carModel, repairPrice, rollTheft, sellPrice, theftChanceBp } from "@/game/cars";
import { weaponPower, weaponPrice } from "@/game/combat";
import { formatDuration, formatMoney, formatNumber } from "@/game/format";
import { rankProgress } from "@/game/ranks";
import { runPlayerAction, type ActionResult } from "./action";
import { countOrThrow } from "./combat";
import type { Ctx } from "./context";
import type { Tx } from "./db";
import { GameError } from "./errors";
import { changeItem, ownedItems } from "./items";
import { post } from "./ledger";
import { assertCarFree } from "./race";
import { assertFree, useCooldown } from "./timers";

/** Past in de kolom (INT) in de database. */
const MAX_POWER = 2_000_000_000;

type Input = { playerId: string; key: string };

export async function buyItem(ctx: Ctx, { playerId, key, itemId, amount: raw = "1" }: Input & { itemId: string; amount?: string }): Promise<ActionResult> {
  const plane = PLANES.find((p) => p.id === itemId);
  const weapon = WEAPONS.find((w) => w.id === itemId);
  const gear = weapon ?? DEFENSES.find((d) => d.id === itemId);
  const item = plane ?? gear ?? TOOLS.find((t) => t.id === itemId);
  if (!item) throw new GameError("Dit is niet te koop.");
  const amount = plane ? 1 : countOrThrow(raw);
  if (amount > SHOP.maxPerPurchase) throw new GameError(`Je kunt er ${formatNumber(SHOP.maxPerPurchase)} tegelijk kopen.`);
  const label = amount === 1 ? item.name : `${formatNumber(amount)}x ${item.name}`;
  return runPlayerAction(ctx, { playerId, key, action: "buyItem" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    if (plane && (await ownedItems(tx, playerId))(itemId) > 0) throw new GameError("Dit vliegtuig heb je al.");
    const price = (weapon ? weaponPrice(item.price, player.type) : item.price) * BigInt(amount);
    await post(tx, now, "AANKOOP", [
      { account: { playerId, kind: "CASH" }, amount: -price },
      { account: { system: "PUT_WINKEL" }, amount: price },
    ], label);
    await changeItem(tx, playerId, itemId, amount);
    if (!gear) return { tone: "goed", message: `${label} gekocht voor ${formatMoney(price)}.` };
    const power = (weapon ? weaponPower(gear.power, player.type) : gear.power) * amount;
    if (player.power + power > MAX_POWER) throw new GameError("Meer power kan niet.");
    await tx.player.update({ where: { id: playerId }, data: { power: { increment: power } } });
    return { tone: "goed", message: `${label} gekocht voor ${formatMoney(price)}. Je power stijgt met ${formatNumber(power)}.` };
  });
}

async function assertGarageSpace(tx: Tx, playerId: string) {
  if ((await tx.car.count({ where: { playerId } })) >= CAR_THEFT.garageSize) throw new GameError("Je garage is vol. Verkoop eerst een auto.");
}

export async function stealCar(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "stealCar" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const tool = bestTool(await ownedItems(tx, playerId));
    if (!tool) throw new GameError("Je hebt gereedschap nodig. Koop eerst een schroevendraaier.");
    await assertGarageSpace(tx, playerId);
    await useCooldown(tx, playerId, "stealCar", now);

    const id = { playerId_crimeId: { playerId, crimeId: "auto" } };
    const stat = (await tx.crimeStat.findUnique({ where: id })) ?? { attempts: 0, successes: 0 };
    const chanceBp = theftChanceBp(stat, tool.bonusBp);
    const o = rollTheft(chanceBp, ctx.rng);
    const won = o.success ? 1 : 0;
    await tx.crimeStat.upsert({
      where: id,
      create: { ...id.playerId_crimeId, attempts: 1, successes: won },
      update: { attempts: { increment: 1 }, successes: { increment: won } },
    });
    await tx.crimeAttempt.create({
      data: { ...id.playerId_crimeId, chanceBp, success: o.success, reward: 0n, rankPoints: won * CAR_THEFT.rankPoints, jailed: !o.success && o.jailSeconds > 0, createdAt: now },
    });
    if (o.success) {
      await tx.car.create({ data: { playerId, modelId: o.model.id, damage: o.damage, country: player.country, createdAt: now } });
      const points = player.rankPoints + CAR_THEFT.rankPoints;
      await tx.player.update({ where: { id: playerId }, data: { rankPoints: points } });
      const after = rankProgress(points);
      const promoted = after.index > rankProgress(player.rankPoints).index ? ` Je bent nu ${after.name}.` : "";
      return { tone: "goed", message: `Gelukt. Een ${o.model.name} met ${o.damage}% schade staat in je garage.${promoted}` };
    }
    if (o.toolBreaks) await changeItem(tx, playerId, tool.id, -1);
    const broke = o.toolBreaks ? ` Je ${tool.name.toLowerCase()} is kapot.` : "";
    if (o.jailSeconds > 0) {
      const until = new Date(now.getTime() + o.jailSeconds * 1_000);
      await tx.jailStay.create({ data: { playerId, reason: "Auto stelen", startedAt: now, until } });
      return { tone: "slecht", message: `Mislukt en gepakt. Je zit ${formatDuration(o.jailSeconds)} in de gevangenis.${broke}` };
    }
    return { tone: "neutraal", message: `Het alarm ging af. Je bent weggekomen.${broke}` };
  });
}

export async function buyCar(ctx: Ctx, { playerId, key, modelId }: Input & { modelId: string }): Promise<ActionResult> {
  const model = carModel(modelId);
  if (!model) throw new GameError("Deze auto staat niet in de showroom.");
  return runPlayerAction(ctx, { playerId, key, action: "buyCar" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    await assertGarageSpace(tx, playerId);
    await post(tx, now, "AUTO_GEKOCHT", [
      { account: { playerId, kind: "CASH" }, amount: -model.price },
      { account: { system: "PUT_AUTOHANDEL" }, amount: model.price },
    ], model.name);
    await tx.car.create({ data: { playerId, modelId, damage: 0, country: player.country, createdAt: now } });
    return { tone: "goed", message: `${model.name} gekocht. Hij staat in je garage.` };
  });
}

export async function handleCar(ctx: Ctx, { playerId, key, carId, what }: Input & { carId: string; what: "sell" | "repair" }): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: `car:${what}` }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const car = /^[0-9a-f-]{36}$/i.test(carId) ? await tx.car.findFirst({ where: { id: carId, playerId } }) : null;
    const model = car && carModel(car.modelId);
    if (!car || !model) throw new GameError("Deze auto heb je niet meer.");
    if (car.country !== player.country) throw new GameError(`Deze auto staat in ${car.country}. Reis daar eerst heen.`);
    await assertCarFree(tx, playerId, car.id);
    if (what === "repair") {
      if (car.damage === 0) throw new GameError("Deze auto heeft geen schade.");
      const cost = repairPrice(model.price, car.damage);
      await post(tx, now, "REPARATIE", [
        { account: { playerId, kind: "CASH" }, amount: -cost },
        { account: { system: "PUT_AUTOHANDEL" }, amount: cost },
      ], model.name);
      await tx.car.update({ where: { id: car.id }, data: { damage: 0 } });
      return { tone: "goed", message: `${model.name} gerepareerd voor ${formatMoney(cost)}.` };
    }
    const price = sellPrice(model.price, car.damage);
    await tx.car.delete({ where: { id: car.id } });
    await post(tx, now, "AUTO_VERKOCHT", [
      { account: { system: "BRON_AUTOHANDEL" }, amount: -price },
      { account: { playerId, kind: "CASH" }, amount: price },
    ], model.name);
    return { tone: "goed", message: `${model.name} verkocht voor ${formatMoney(price)}.` };
  });
}
