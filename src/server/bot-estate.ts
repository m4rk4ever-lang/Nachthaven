import { randomUUID } from "node:crypto";
import { BOTS, CASINO, LAND, MAP, MATERIALS, PROPERTIES, PROPERTY, STOCKS, type CasinoGame } from "@/config/balance";
import { carModel } from "@/game/cars";
import { handValue, rankOf } from "@/game/casino";
import { materialOf } from "@/game/estate";
import { moveBetweenOwnAccounts } from "./bank";
import { buyObject, play, playHand, visibleHand } from "./casino";
import type { Ctx } from "./context";
import { db } from "./db";
import { GameError } from "./errors";
import { attackSpot, buildOnSpot, buyLand, buyMaterial, buyProperty, buySpot, collectLand, collectSpots, robLand, upgradeProperty } from "./estate";
import { buyListing, createListing, tradeStock } from "./market";

const key = () => randomUUID();
async function tried(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    if (error instanceof GameError) return false;
    throw error;
  }
}
const pick = <T>(ctx: Ctx, list: readonly T[]): T | undefined => (list.length > 0 ? list[ctx.rng(list.length)] : undefined);
const include = { accounts: true, spots: true, lands: true, properties: true, shares: true, items: true } as const;
type Bot = NonNullable<Awaited<ReturnType<typeof load>>>;
const load = (id: string) => db.player.findUnique({ where: { id }, include });
const cashOf = (b: Bot) => b.accounts.find((a) => a.kind === "CASH")!.balance;
const bankOf = (b: Bot) => b.accounts.find((a) => a.kind === "BANK")!.balance;

/** Haalt zo nodig geld van de bank, maar geeft nooit meer uit dan een derde van het vermogen. */
async function afford(ctx: Ctx, bot: Bot, price: bigint): Promise<boolean> {
  const cash = cashOf(bot);
  if ((cash + bankOf(bot)) / 3n < price) return false;
  return cash >= price || tried(() => moveBetweenOwnAccounts(ctx, "withdraw", { playerId: bot.id, amount: String(price - cash), key: key() }));
}

const DEEDS: ((ctx: Ctx, bot: Bot) => Promise<unknown>)[] = [
  async (ctx, bot) => {
    const playerId = bot.id;
    const ready = bot.properties.find((p) => p.readyAt <= ctx.now());
    if (ready) {
      const material = materialOf(PROPERTIES.find((p) => p.id === ready.kind)!.material)!;
      const missing = PROPERTY.itemsPerLevel - (bot.items.find((i) => i.itemId === material.id)?.quantity ?? 0);
      if (missing > 0 && (!(await afford(ctx, bot, material.price * BigInt(missing))) || !(await tried(() => buyMaterial(ctx, { playerId, id: material.id, amount: String(missing), key: key() }))))) return;
      await tried(() => upgradeProperty(ctx, { playerId, kind: ready.kind, key: key() }));
      return;
    }
    const wish = PROPERTIES.find((p) => !bot.properties.some((mine) => mine.kind === p.id));
    if (wish && (await afford(ctx, bot, wish.price))) await tried(() => buyProperty(ctx, { playerId, kind: wish.id, key: key() }));
  },
  async (ctx, bot) => {
    const playerId = bot.id;
    if (bot.spots.some((s) => s.building > 0)) await tried(() => collectSpots(ctx, { playerId, key: key() }));
    const here = bot.spots.filter((s) => s.country === bot.country);
    const grow = here.find((s) => s.building < 3);
    const next = grow && MAP.buildings[grow.building + 1];
    if (grow && next && (await afford(ctx, bot, next.price))) {
      await tried(() => buildOnSpot(ctx, { playerId, number: String(grow.number), key: key() }));
      return;
    }
    if (bot.spots.length >= BOTS.maxSpots || !(await afford(ctx, bot, MAP.price))) return;
    const taken = await db.spot.findMany({ where: { country: bot.country, ownerId: { not: null } }, select: { number: true } });
    const free = Array.from({ length: MAP.columns * MAP.rows }, (_, i) => i).filter((n) => !taken.some((t) => t.number === n));
    if (free.length <= BOTS.freeSpots) return;
    const number = pick(ctx, free);
    if (number !== undefined) await tried(() => buySpot(ctx, { playerId, number: String(number), key: key() }));
  },
  async (ctx, bot) => {
    if (bot.bullets < MAP.attackBullets || ctx.rng(BOTS.spotAttackOneIn) !== 0) return;
    const target = pick(ctx, await db.spot.findMany({ where: { country: bot.country, ownerId: { not: null }, NOT: { ownerId: bot.id } }, take: 40 }));
    if (target) await tried(() => attackSpot(ctx, { playerId: bot.id, number: String(target.number), key: key() }));
  },
  async (ctx, bot) => {
    const playerId = bot.id;
    if (bot.lands.length > 0) return tried(() => collectLand(ctx, { playerId, key: key() }));
    if (bankOf(bot) > LAND.price * 2n && (await db.land.count({ where: { ownerId: { not: null } } })) < BOTS.maxLands) return tried(() => buyLand(ctx, { playerId, key: key() }));
    if (bot.bullets >= LAND.robbery.bullets && ctx.rng(BOTS.landRobOneIn) === 0) return tried(() => robLand(ctx, { playerId, key: key() }));
  },
  async (ctx, bot) => {
    const holding = pick(ctx, bot.shares);
    if (holding && ctx.rng(2) === 0) return tried(() => tradeStock(ctx, { playerId: bot.id, stockId: holding.stockId, amount: String(holding.quantity), what: "sell", key: key() }));
    const stock = pick(ctx, STOCKS)!;
    const row = await db.stockPrice.findFirst({ where: { stockId: stock.id }, orderBy: { roundAt: "desc" } });
    const amount = row ? Number(bankOf(bot) / 12n / BigInt(row.price)) : 0;
    if (amount > 0) await tried(() => tradeStock(ctx, { playerId: bot.id, stockId: stock.id, amount: String(Math.min(amount, 100_000)), what: "buy", key: key() }));
  },
  async (ctx, bot) => {
    const playerId = bot.id;
    const car = await db.car.findFirst({ where: { playerId, country: bot.country } });
    const spare = bot.items.find((i) => MATERIALS.some((m) => m.id === i.itemId) && i.quantity > 2);
    // Bieden iets onder de winkelprijs aan.
    if (spare) {
      if ((await db.listing.count({ where: { itemId: spare.itemId } })) >= BOTS.maxSameListings) return;
      const price = (materialOf(spare.itemId)!.price * BigInt(120 + ctx.rng(70))) / 100n;
      return tried(() => createListing(ctx, { playerId, what: spare.itemId, amount: "2", price: String(price), key: key() }));
    }
    if (car && ctx.rng(2) === 0) {
      const value = (carModel(car.modelId)!.price * BigInt(100 - car.damage)) / 100n;
      return tried(() => createListing(ctx, { playerId, what: car.id, amount: "1", price: String((value * BigInt(75 + ctx.rng(20))) / 100n + 1n), key: key() }));
    }
  },
  /** Koopt aanbod dat onder de echte waarde ligt. */
  async (ctx, bot) => {
    const listings = await db.listing.findMany({ where: { sellerId: { not: bot.id }, kind: { not: "CREDITS" }, createdAt: { lt: new Date(ctx.now().getTime() - BOTS.marketMinutes * 60_000) } }, take: 60, orderBy: { createdAt: "asc" } });
    const cars = await db.car.findMany({ where: { id: { in: listings.flatMap((l) => (l.carId ? [l.carId] : [])) } } });
    const deal = pick(ctx, listings.filter((l) => {
      const car = cars.find((c) => c.id === l.carId);
      const value = car ? (carModel(car.modelId)!.price * BigInt(100 - car.damage)) / 100n : (materialOf(l.itemId ?? "")?.price ?? 0n) * BigInt(l.quantity);
      return l.price <= value;
    }));
    if (deal && (await afford(ctx, bot, deal.price))) await tried(() => buyListing(ctx, { playerId: bot.id, id: deal.id, key: key() }));
  },
  /** Rijke bots kopen een casino-object. */
  async (ctx, bot) => {
    if (bankOf(bot) < CASINO.objectPrice * 2n) return;
    const owned = await db.casinoObject.findMany({ where: { country: bot.country, ownerId: { not: null } } });
    if (owned.length >= BOTS.maxCasinoObjects || owned.filter((o) => o.ownerId === bot.id).length >= 2) return;
    const free = (Object.keys(CASINO.games) as CasinoGame[]).filter((g) => !owned.some((o) => o.game === g));
    const game = pick(ctx, free);
    if (game) await tried(() => buyObject(ctx, { playerId: bot.id, game, key: key() }));
  },
];

const PICKS: Partial<Record<CasinoGame, (ctx: Ctx) => string>> = {
  roulette: (ctx) => pick(ctx, ["rood", "zwart", "even", "17", String(ctx.rng(37))])!,
  punto: (ctx) => pick(ctx, ["speler", "bank", "bank", "gelijk"])!,
  number: (ctx) => String(1 + ctx.rng(10)),
  keno: (ctx) => {
    const picks = new Set<number>();
    for (let n = 1 + ctx.rng(80); picks.size < 5; n = (n + 7 + ctx.rng(9)) % 80) picks.add(n + 1);
    return [...picks].join(" ");
  },
};
/** Eén bot speelt een spel, ook blackjack, poker en hoger lager, met een gewone strategie. */
async function gamble(ctx: Ctx, bot: Bot) {
  const playerId = bot.id;
  const bet = cashOf(bot) / BigInt(20 + ctx.rng(60));
  const game = pick(ctx, Object.keys(CASINO.games) as CasinoGame[])!;
  const object = await db.casinoObject.findUnique({ where: { game_country: { game, country: bot.country } } });
  const max = object?.ownerId ? object.maxBet : CASINO.houseMaxBet;
  if (bet < CASINO.minBet) return;
  await tried(() => play(ctx, { playerId, game, bet: String(bet > max ? max : bet), pick: PICKS[game]?.(ctx) ?? "", key: key() }));
  for (let i = 0; i < 10; i++) {
    const hand = await visibleHand(playerId);
    if (!hand) return;
    const ranks = hand.cards.map(rankOf);
    const hold = ranks.flatMap((r, n) => (ranks.filter((x) => x === r).length > 1 || r >= 11 ? [String(n)] : []));
    const move = hand.game === "blackjack" ? (handValue(hand.cards) < (handValue(hand.dealer) >= 7 ? 17 : 13) ? "hit" : "stand") : ranks[0]! < 6 ? "hoger" : "lager";
    if (!(await tried(() => playHand(ctx, { playerId, move, hold, key: key() })))) return;
  }
}

/** Per ronde: een paar bots regelen hun bezit en een paar bots zitten in het casino. */
export async function runBotEstate(ctx: Ctx): Promise<void> {
  const ids = await db.player.findMany({ where: { isBot: true, lobby: null, jailStays: { none: { until: { gt: ctx.now() } } } }, select: { id: true } });
  for (let i = 0; i < 4; i++) {
    const bot = await load(pick(ctx, ids)?.id ?? randomUUID());
    if (bot) await DEEDS[ctx.rng(DEEDS.length)]!(ctx, bot);
  }
  for (let i = 0; i < 3; i++) {
    const bot = await load(pick(ctx, ids)?.id ?? randomUUID());
    if (bot) await gamble(ctx, bot);
  }
}
