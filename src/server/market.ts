import { EXCHANGE, MARKET, MATERIALS, STOCKS, TOOLS } from "@/config/balance";
import type { Listing } from "@/generated/prisma/client";
import { carModel } from "@/game/cars";
import { buyCost, nextPrice, sellValue } from "@/game/estate";
import { formatMoney, formatNumber } from "@/game/format";
import { parseAmount } from "@/game/money";
import type { Rng } from "@/game/random";
import { runPlayerAction, type ActionResult } from "./action";
import { countOrThrow } from "./combat";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { logGame } from "./game-log";
import { changeItem } from "./items";
import { post, type Posting } from "./ledger";
import { usableCar } from "./race";
import { assertFree } from "./timers";

type Input = { playerId: string; key: string };
const UUID = /^[0-9a-f-]{36}$/i;
const good = (message: string): ActionResult => ({ tone: "goed", message });

// --- Beurs -----------------------------------------------------------------------

/** Periodieke taak: elk uur een nieuwe koers. Gemiste uren worden één voor één ingehaald. */
export const exchangeRound = (rng: Rng) => async (tx: Tx, roundAt: Date, now: Date) => {
  for (const stock of STOCKS) {
    const last = await tx.stockPrice.findFirst({ where: { stockId: stock.id, roundAt: { lt: roundAt } }, orderBy: { roundAt: "desc" } });
    const next = last ? nextPrice(last.price, stock.swing, rng) : stock.start;
    if (next === null) {
      await tx.stockHolding.deleteMany({ where: { stockId: stock.id } });
      await logGame(tx, "BEURS", `${stock.name} is failliet. De aandelen zijn niets meer waard, er komt een nieuwe uitgifte`, now);
    }
    await tx.stockPrice.create({ data: { stockId: stock.id, roundAt, price: next ?? stock.start } });
  }
  await tx.stockPrice.deleteMany({ where: { roundAt: { lt: new Date(roundAt.getTime() - EXCHANGE.historyHours * 3_600_000) } } });
};
const currentPrice = async (tx: Tx, stockId: string) => {
  const row = await tx.stockPrice.findFirst({ where: { stockId }, orderBy: { roundAt: "desc" } });
  if (!row) throw new GameError("De beurs is nog niet open. Probeer het over een minuut.");
  return row.price;
};

export async function tradeStock(ctx: Ctx, { playerId, key, stockId, amount: raw, what }: Input & { stockId: string; amount: string; what: "buy" | "sell" }): Promise<ActionResult> {
  const stock = STOCKS.find((s) => s.id === stockId);
  if (!stock) throw new GameError("Dit aandeel bestaat niet.");
  const quantity = countOrThrow(raw);
  return runPlayerAction(ctx, { playerId, key, action: `stock:${what}` }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    // Gedeelde lock: een nieuwe koers of faillissement kan er niet tussendoor.
    await tx.$queryRaw`SELECT "price" FROM "StockPrice" WHERE "stockId" = ${stockId} FOR SHARE`;
    const price = await currentPrice(tx, stockId);
    const id = { playerId_stockId: { playerId, stockId } };
    const mine = await tx.stockHolding.findUnique({ where: id });
    if (what === "buy") {
      if ((mine?.quantity ?? 0) + quantity > EXCHANGE.maxShares) throw new GameError(`Je mag ${formatNumber(EXCHANGE.maxShares)} aandelen per bedrijf hebben.`);
      const cost = buyCost(price, quantity);
      await post(tx, now, "AANDELEN_GEKOCHT", [
        { account: { playerId, kind: "BANK" }, amount: -cost },
        { account: { system: "PUT_BEURS" }, amount: cost },
      ], `${quantity}x ${stock.name}`);
      await tx.stockHolding.upsert({ where: id, create: { playerId, stockId, quantity, cost }, update: { quantity: { increment: quantity }, cost: { increment: cost } } });
      return good(`${formatNumber(quantity)}x ${stock.name} gekocht voor ${formatMoney(cost)}.`);
    }
    if (!mine || mine.quantity < quantity) throw new GameError("Zoveel aandelen heb je niet.");
    const value = sellValue(price, quantity);
    if (value > 0n) {
      await post(tx, now, "AANDELEN_VERKOCHT", [
        { account: { system: "BRON_BEURS" }, amount: -value },
        { account: { playerId, kind: "BANK" }, amount: value },
      ], `${quantity}x ${stock.name}`);
    }
    const left = mine.quantity - quantity;
    if (left === 0) await tx.stockHolding.delete({ where: id });
    else await tx.stockHolding.update({ where: id, data: { quantity: left, cost: (mine.cost * BigInt(left)) / BigInt(mine.quantity) } });
    return good(`${formatNumber(quantity)}x ${stock.name} verkocht voor ${formatMoney(value)}.`);
  });
}

// --- Marktplaats --------------------------------------------------------------------

/** Verhandelbare voorwerpen. Wapens niet: die zitten al in je power. Smokkelwaar niet: daarvoor geldt je limiet. */
export const TRADABLE = [...MATERIALS, ...TOOLS].map((x) => ({ id: x.id as string, name: x.name as string }));

export async function createListing(
  ctx: Ctx,
  { playerId, key, what, amount: rawAmount, price: rawPrice }: Input & { what: string; amount: string; price: string },
): Promise<ActionResult> {
  const price = parseAmount(rawPrice);
  if (!price || price > MARKET.maxPrice) throw new GameError("Vul een prijs in, hoger dan nul.");
  return runPlayerAction(ctx, { playerId, key, action: "market:list" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    if ((await tx.listing.count({ where: { sellerId: playerId } })) >= MARKET.maxListings) throw new GameError(`Je kunt ${MARKET.maxListings} dingen tegelijk aanbieden.`);
    const base = { sellerId: playerId, price, createdAt: now };
    if (UUID.test(what)) {
      const car = await usableCar(tx, playerId, player.country, what);
      await tx.listing.create({ data: { ...base, kind: "CAR", carId: car.id } });
      return good(`${carModel(car.modelId)!.name} staat te koop voor ${formatMoney(price)}.`);
    }
    const quantity = countOrThrow(rawAmount);
    if (what === "credits") {
      if (player.credits < quantity) throw new GameError("Zoveel credits heb je niet.");
      await tx.player.update({ where: { id: playerId }, data: { credits: { decrement: quantity } } });
      await tx.listing.create({ data: { ...base, kind: "CREDITS", quantity } });
      return good(`${formatNumber(quantity)} credits staan te koop voor ${formatMoney(price)}.`);
    }
    const item = TRADABLE.find((t) => t.id === what);
    if (!item) throw new GameError("Dit kun je niet verkopen.");
    await changeItem(tx, playerId, item.id, -quantity);
    await tx.listing.create({ data: { ...base, kind: "ITEM", itemId: item.id, quantity } });
    return good(`${formatNumber(quantity)}x ${item.name.toLowerCase()} staat te koop voor ${formatMoney(price)}.`);
  });
}

/** Geeft het aangebodene aan een speler: de koper, of de verkoper bij intrekken. */
async function handOver(tx: Tx, listing: Listing, toId: string) {
  await tx.listing.delete({ where: { id: listing.id } });
  if (listing.kind === "ITEM") await changeItem(tx, toId, listing.itemId!, listing.quantity);
  if (listing.kind === "CREDITS") await tx.player.update({ where: { id: toId }, data: { credits: { increment: listing.quantity } } });
  if (listing.kind === "CAR" && toId !== listing.sellerId) {
    const { count } = await tx.car.updateMany({ where: { id: listing.carId!, playerId: listing.sellerId }, data: { playerId: toId } });
    if (count === 0) throw new GameError("Deze auto is er niet meer.");
  }
}

export async function buyListing(ctx: Ctx, { playerId, key, id }: Input & { id: string }): Promise<ActionResult> {
  const found = UUID.test(id) ? await db.listing.findUnique({ where: { id } }) : null;
  if (!found) throw new GameError("Dit aanbod is al weg.");
  if (found.sellerId === playerId) throw new GameError("Dit is je eigen aanbod.");
  // De verkoper is gelockt: twee kopers tegelijk kan niet.
  return runPlayerAction(ctx, { playerId, others: [found.sellerId], key, action: "market:buy" }, async (tx, player, now, players) => {
    await assertFree(tx, playerId, now);
    const listing = await tx.listing.findUnique({ where: { id } });
    if (!listing) throw new GameError("Dit aanbod is al weg.");
    if (listing.kind === "CAR" && (await tx.car.count({ where: { playerId } })) >= 20) throw new GameError("Je garage is vol.");
    const fee = (listing.price * BigInt(MARKET.feeBp)) / 10_000n;
    const postings: Posting[] = [
      { account: { playerId, kind: "CASH" }, amount: -listing.price },
      { account: { playerId: listing.sellerId, kind: "BANK" }, amount: listing.price - fee },
      { account: { system: "PUT_MARKT" }, amount: fee },
    ];
    await post(tx, now, "MARKTPLAATS", postings.filter((p) => p.amount !== 0n), `${player.name} koopt van ${players.get(listing.sellerId)!.name}`);
    await handOver(tx, listing, playerId);
    return good(`Gekocht voor ${formatMoney(listing.price)}.`);
  });
}

export async function cancelListing(ctx: Ctx, { playerId, key, id }: Input & { id: string }): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "market:cancel" }, async (tx) => {
    const listing = UUID.test(id) ? await tx.listing.findFirst({ where: { id, sellerId: playerId } }) : null;
    if (!listing) throw new GameError("Dit aanbod is al weg.");
    await handOver(tx, listing, playerId);
    return { tone: "neutraal", message: "Je aanbod is ingetrokken en teruggegeven." };
  });
}

/** Oud aanbod gaat terug naar de verkoper. */
export async function expireListings(tx: Tx, now: Date) {
  const old = await tx.listing.findMany({ where: { createdAt: { lt: new Date(now.getTime() - MARKET.days * 86_400_000) } }, take: 200 });
  if (old.length === 0) return;
  await tx.$queryRaw`SELECT "id" FROM "Player" WHERE "id" = ANY(${[...new Set(old.map((l) => l.sellerId))]}::uuid[]) ORDER BY "id" FOR UPDATE`;
  for (const { id } of old) {
    const listing = await tx.listing.findUnique({ where: { id } });
    if (listing) await handOver(tx, listing, listing.sellerId);
  }
}

/** Bij overlijden: aandelen en aanbod zijn weg, credits komen terug. */
export async function loseTrade(tx: Tx, playerId: string) {
  await tx.stockHolding.deleteMany({ where: { playerId } });
  for (const listing of await tx.listing.findMany({ where: { sellerId: playerId } })) {
    if (listing.kind === "CREDITS") await handOver(tx, listing, playerId);
    else await tx.listing.delete({ where: { id: listing.id } });
  }
}
