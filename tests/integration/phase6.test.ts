import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXCHANGE, LAND, MAP, MARKET, PROPERTIES, STOCKS } from "@/config/balance";
import { buyCost, landPending, nextPrice, sellValue, spotIncome } from "@/game/estate";
import { secureRng } from "@/game/random";
import { travelSeconds } from "@/game/trade";
import { runBotEstate } from "@/server/bot-estate";
import { runBots } from "@/server/bots";
import { handleCar } from "@/server/cars";
import { attack, murder } from "@/server/combat";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { attackSpot, buildOnSpot, buyJet, buyLand, buyMaterial, buyProperty, buySpot, collectLand, collectSpots, robLand, upgradeProperty } from "@/server/estate";
import { runDueJobs } from "@/server/jobs";
import { post, prepareSystemAccounts } from "@/server/ledger";
import { buyListing, cancelListing, createListing, tradeStock } from "@/server/market";
import { balances, clearDatabase, key, ledgerProblems, newPlayer, testCtx } from "./helpers";

beforeEach(clearDatabase);
afterEach(async () => expect(await ledgerProblems()).toEqual([]));

const give = async (ctx: Ctx, playerId: string, amount: bigint, kind: "CASH" | "BANK" = "CASH") => {
  await prepareSystemAccounts();
  await db.$transaction((tx) => post(tx, ctx.now(), "TEST", [{ account: { system: "BRON_START" }, amount: -amount }, { account: { playerId, kind }, amount }]));
};
const ok = async (jobs: Promise<unknown>[]) => (await Promise.allSettled(jobs)).filter((r) => r.status === "fulfilled").length;
async function people(ctx: Ctx, ...names: string[]) {
  const ids: string[] = [];
  for (const n of names) {
    const { playerId } = await newPlayer(ctx, n);
    await give(ctx, playerId, 9_999_500n);
    ids.push(playerId);
  }
  await db.player.updateMany({ data: { bullets: 10_000, newcomerUntil: null } });
  return ids as [string, string, string];
}
const HOUR = 3_600;

describe("eigendommen", () => {
  it("elke 18 uur een upgrade met 2 voorwerpen, op level 4 verkocht en terug naar 0", async () => {
    const { ctx, forward } = testCtx();
    const [a] = await people(ctx, "Anna");
    const up = () => upgradeProperty(ctx, { playerId: a, kind: "kiosk", key: key() });
    await buyProperty(ctx, { playerId: a, kind: "kiosk", key: key() });
    await expect(up()).rejects.toThrow("18:00:00");
    forward(18 * HOUR);
    await expect(up()).rejects.toThrow("2x hout nodig");
    await buyMaterial(ctx, { playerId: a, id: "hout", amount: "8", key: key() });
    expect(await ok([up(), up(), up()])).toBe(1);
    for (let i = 0; i < 3; i++) {
      forward(18 * HOUR);
      await up();
    }
    expect(await db.property.findFirstOrThrow()).toMatchObject({ level: 0, sold: 1 });
    expect((await balances(a)).cash).toBe(10_000_000n - 20_000n - 8_000n + 25_000n);
  });
  it("een volledige ronde levert meer op dan de voorwerpen kosten", () => {
    const cost = { hout: 1_000n, staal: 5_000n, glas: 25_000n, marmer: 100_000n };
    for (const p of PROPERTIES) expect(p.reward > cost[p.material] * 8n).toBe(true);
  });
});

describe("plattegrond", () => {
  it("tien kopers tegelijk op dezelfde spot: één krijgt hem, de rest betaalt niets", async () => {
    const { ctx } = testCtx();
    const ids = await people(ctx, ...Array.from({ length: 10 }, (_, i) => `Koper${i}`));
    expect(await ok(ids.map((playerId) => buySpot(ctx, { playerId, number: "7", key: key() })))).toBe(1);
    const paid = await db.account.count({ where: { kind: "CASH", balance: 10_000_000n - MAP.price } });
    expect(paid).toBe(1);
    await expect(buySpot(ctx, { playerId: ids[0], number: "40", key: key() })).rejects.toThrow("bestaat niet");
  });

  it("bouwen, ophalen per heel uur en veroveren met schade", async () => {
    const { ctx, forward } = testCtx("win");
    const [a, b] = await people(ctx, "Anna", "Bram");
    await buySpot(ctx, { playerId: a, number: "0", key: key() });
    await buildOnSpot(ctx, { playerId: a, number: "0", key: key() });
    await buildOnSpot(ctx, { playerId: a, number: "0", key: key() });
    const before = (await balances(a)).cash;
    forward(2.5 * HOUR);
    expect(await ok(Array.from({ length: 5 }, () => collectSpots(ctx, { playerId: a, key: key() })))).toBe(1);
    expect((await balances(a)).cash).toBe(before + 5_600n);
    const grab = () => attackSpot(ctx, { playerId: b, number: "0", key: key() });
    await expect(grab()).rejects.toThrow("nog beschermd");
    forward(12 * HOUR);
    await grab();
    // Anna krijgt nog wat klaarstond, Bram een gebouw van één niveau lager.
    expect((await balances(a)).cash).toBe(before + 5_600n + 12n * 2_800n);
    const { ownerId, building } = await db.spot.findFirstOrThrow();
    expect({ ownerId, building }).toEqual({ ownerId: b, building: 1 });
  });

  it("meer dan 5 spots geeft 45 minuten bescherming na een Attack", async () => {
    const { ctx } = testCtx("win");
    const [a, b] = await people(ctx, "Anna", "Bram");
    for (let i = 0; i < 6; i++) await buySpot(ctx, { playerId: a, number: String(i), key: key() });
    await db.player.update({ where: { id: b }, data: { power: 10 } });
    await attack(ctx, { playerId: b, targetName: "Anna", key: key() });
    const { protectedUntil } = await db.player.findUniqueOrThrow({ where: { id: a } });
    expect((protectedUntil!.getTime() - ctx.now().getTime()) / 60_000).toBe(45);
  });
  it("opbrengst heeft een maximum", () => {
    expect(spotIncome(1, 0, 100 * 3_600_000).income).toBe(24n * 600n);
    expect(landPending(0n, 0, 1_000 * 3_600_000).pending).toBe(48n * LAND.incomePerHour);
  });
});

it("landowner: één per land en per speler, privévliegtuig, overval haalt alleen weg wat klaarstaat", async () => {
  const { ctx, forward } = testCtx("win");
  const [a, b] = await people(ctx, "Anna", "Bram");
  for (const id of [a, b]) await give(ctx, id, 60_000_000n, "BANK");
  expect(await ok([buyLand(ctx, { playerId: a, key: key() }), buyLand(ctx, { playerId: b, key: key() })])).toBe(1);
  const { ownerId } = await db.land.findFirstOrThrow();
  const [owner, other] = ownerId === a ? [a, b] : [b, a];
  await db.player.update({ where: { id: owner }, data: { country: "Spanje" } });
  await expect(buyLand(ctx, { playerId: owner, key: key() })).rejects.toThrow("Eén land");
  await buyJet(ctx, { playerId: owner, key: key() });
  await expect(buyJet(ctx, { playerId: other, key: key() })).rejects.toThrow("Alleen een landowner");
  expect(travelSeconds((id) => (id === "privejet" ? 1 : 0))).toBe(900);
  await expect(robLand(ctx, { playerId: other, key: key() })).rejects.toThrow("niets te halen");
  forward(10 * HOUR);
  const cash = (await balances(other)).cash;
  await robLand(ctx, { playerId: other, key: key() }); // laagste deel: 25% van $600.000
  expect((await balances(other)).cash).toBe(cash + 150_000n);
  await expect(robLand(ctx, { playerId: other, key: key() })).rejects.toThrow("Wacht nog 24:00:00");
  const mine = (await balances(owner)).cash;
  await collectLand(ctx, { playerId: owner, key: key() });
  expect((await balances(owner)).cash).toBe(mine + 450_000n);
});

describe("beurs", () => {
  it("koersen bewegen gemiddeld niet omhoog, en heen en weer handelen kost geld", () => {
    // Ook lage koersen mogen niet door afronden wegzakken.
    for (const [price, swing] of [[10_000, 500], [120, 150], [40, 400]] as const) {
      let sum = 0;
      for (let i = 0; i < 100_000; i++) sum += nextPrice(price, swing, secureRng)!;
      expect(Math.abs(sum / 100_000 / price - 1)).toBeLessThan(0.0015);
    }
    expect(nextPrice(EXCHANGE.bankruptBelow, 500, () => 0)).toBeNull();
    for (const n of [1, 7, 999]) expect(sellValue(120, n) < buyCost(120, n)).toBe(true);
  });

  it("kopen en verkopen tegen de uurkoers, gelijktijdig nooit meer dan je hebt", async () => {
    const { ctx, forward } = testCtx();
    const [a] = await people(ctx, "Anna");
    await give(ctx, a, 100_000n, "BANK");
    const trade = (what: "buy" | "sell", amount: string) => tradeStock(ctx, { playerId: a, stockId: "kade", amount, what, key: key() });
    await expect(trade("buy", "1")).rejects.toThrow("nog niet open");
    forward(120);
    await runDueJobs(ctx);
    await trade("buy", "100"); // $120 per stuk, 1% kosten
    expect((await balances(a)).bank).toBe(100_000n - 12_120n);
    expect(await ok(Array.from({ length: 6 }, () => trade("sell", "40")))).toBe(2);
    expect(await db.stockHolding.findFirstOrThrow()).toMatchObject({ quantity: 20, cost: 2_424n });
  });

  it("haalt gemiste uren in, en faillissement maakt aandelen waardeloos", async () => {
    const { ctx, forward } = testCtx("win"); // laagste worp: elke koers daalt maximaal
    const [a] = await people(ctx, "Anna");
    await give(ctx, a, 100_000n, "BANK");
    forward(120);
    await runDueJobs(ctx);
    await tradeStock(ctx, { playerId: a, stockId: "lamp", amount: "10", what: "buy", key: key() });
    forward(60 * HOUR);
    await runDueJobs(ctx);
    expect(await db.stockPrice.count({ where: { stockId: "kade" } })).toBe(61);
    expect(await db.stockHolding.count()).toBe(0);
    expect(await db.gameLog.count({ where: { kind: "BEURS" } })).toBeGreaterThan(0);
    expect(STOCKS.length).toBe(6);
  });
});

describe("marktplaats", () => {
  it("escrow: voorwerp is weg bij de verkoper, één van tien kopers krijgt het", async () => {
    const { ctx } = testCtx();
    const [a, ...buyers] = await people(ctx, "Anna", ...Array.from({ length: 10 }, (_, i) => `Koper${i}`));
    await buyMaterial(ctx, { playerId: a, id: "glas", amount: "3", key: key() });
    const list = (amount: string) => createListing(ctx, { playerId: a, what: "glas", amount, price: "50.000", key: key() });
    await expect(list("4")).rejects.toThrow("Zoveel heb je er niet");
    await list("3");
    await expect(list("1")).rejects.toThrow("Zoveel heb je er niet");
    const { id } = await db.listing.findFirstOrThrow();
    expect(await ok(buyers.map((playerId) => buyListing(ctx, { playerId, id, key: key() })))).toBe(1);
    expect((await balances(a)).bank).toBe(49_000n); // 2% kosten
    expect((await db.item.aggregate({ _sum: { quantity: true }, where: { itemId: "glas" } }))._sum.quantity).toBe(3);
  });

  it("auto is geblokkeerd tot verkoop, credits komen terug bij intrekken en verlopen", async () => {
    const { ctx, forward } = testCtx();
    const [a, b] = await people(ctx, "Anna", "Bram");
    const car = await db.car.create({ data: { playerId: a, modelId: "polder", damage: 0, country: "Nederland", createdAt: ctx.now() } });
    await createListing(ctx, { playerId: a, what: car.id, amount: "1", price: "3000", key: key() });
    await expect(handleCar(ctx, { playerId: a, carId: car.id, what: "sell", key: key() })).rejects.toThrow("marktplaats");
    await buyListing(ctx, { playerId: b, id: (await db.listing.findFirstOrThrow()).id, key: key() });
    expect((await db.car.findFirstOrThrow()).playerId).toBe(b);
    await db.player.update({ where: { id: a }, data: { credits: 10 } });
    const list = () => createListing(ctx, { playerId: a, what: "credits", amount: "10", price: "1000", key: key() });
    const credits = async () => (await db.player.findUniqueOrThrow({ where: { id: a } })).credits;
    await list();
    expect(await credits()).toBe(0);
    await cancelListing(ctx, { playerId: a, id: (await db.listing.findFirstOrThrow()).id, key: key() });
    expect(await credits()).toBe(10);
    await list();
    forward((MARKET.days * 24 + 1) * HOUR);
    await runDueJobs(ctx);
    expect(await credits()).toBe(10);
    await expect(createListing(ctx, { playerId: a, what: "pistool", amount: "1", price: "5", key: key() })).rejects.toThrow("niet verkopen");
  });
});

it("dood: aandelen, eigendommen, spots en land weg, credits blijven", async () => {
  const { ctx, forward } = testCtx("win");
  const [a, b] = await people(ctx, "Anna", "Bram");
  await give(ctx, b, 30_000_000n, "BANK");
  forward(120);
  await runDueJobs(ctx);
  await buyProperty(ctx, { playerId: b, kind: "kiosk", key: key() });
  await buySpot(ctx, { playerId: b, number: "3", key: key() });
  await buyLand(ctx, { playerId: b, key: key() });
  await tradeStock(ctx, { playerId: b, stockId: "kade", amount: "5", what: "buy", key: key() });
  await db.player.update({ where: { id: b }, data: { credits: 25 } });
  await createListing(ctx, { playerId: b, what: "credits", amount: "5", price: "1000", key: key() });
  await murder(ctx, { playerId: a, targetName: "Bram", bullets: "5000", key: key() });
  expect([await db.property.count(), await db.stockHolding.count(), await db.listing.count()]).toEqual([0, 0, 0]);
  expect((await db.spot.findFirstOrThrow()).ownerId).toBeNull();
  expect((await db.land.findFirstOrThrow()).ownerId).toBeNull();
  expect((await db.player.findUniqueOrThrow({ where: { id: b } })).credits).toBe(25);
});

it("bots beheren bezit en spelen alle casinospellen zonder fouten", async () => {
  const { ctx, forward } = testCtx();
  let n = 0;
  const spread: Ctx = { ...ctx, rng: (max) => Math.floor(((n = (n * 48_271 + 11) % 2_147_483_647) / 2_147_483_647) * max) };
  await runBots(spread);
  forward(120);
  await runDueJobs(spread);
  for (const p of await db.player.findMany({ take: 60 })) await give(ctx, p.id, 40_000_000n, "BANK");
  for (let i = 0; i < 120; i++) {
    forward(600);
    await runBotEstate(spread);
  }
  expect(await db.spot.count()).toBeGreaterThan(0);
  expect(await db.property.count()).toBeGreaterThan(0);
  expect(await db.ledgerTransaction.count({ where: { reason: "CASINO_UITSLAG" } })).toBeGreaterThan(5);
  expect(await db.casinoObject.count({ where: { ownerId: { not: null } } })).toBeGreaterThan(0);
  expect(await db.casinoHand.count()).toBe(0);
}, 120_000);
