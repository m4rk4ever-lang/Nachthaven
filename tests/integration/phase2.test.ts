import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buyCar, buyItem, handleCar, stealCar } from "@/server/cars";
import type { Ctx } from "@/server/context";
import { commitCrime } from "@/server/crime";
import { db } from "@/server/db";
import { helpPrisoner } from "@/server/jail";
import { post, prepareSystemAccounts } from "@/server/ledger";
import { collectPimpIncome, currentPrices, pimp, placeWindows, smuggle, travel } from "@/server/trade";
import { balances, clearDatabase, key, ledgerProblems, newPlayer, testCtx } from "./helpers";

beforeEach(clearDatabase);
afterEach(async () => expect(await ledgerProblems()).toEqual([]));

const give = async (ctx: Ctx, playerId: string, amount: bigint) => {
  await prepareSystemAccounts();
  await db.$transaction((tx) =>
    post(tx, ctx.now(), "TEST", [{ account: { system: "BRON_START" }, amount: -amount }, { account: { playerId, kind: "CASH" }, amount }]),
  );
};
const many = async (n: number, work: () => Promise<unknown>) =>
  (await Promise.allSettled(Array.from({ length: n }, work))).filter((r) => r.status === "fulfilled").length;

describe("auto's", () => {
  it("stelen kan alleen met gereedschap, daarna repareren en één keer verkopen", async () => {
    const { ctx } = testCtx("win");
    const { playerId } = await newPlayer(ctx, "Anna");
    await expect(stealCar(ctx, { playerId, key: key() })).rejects.toThrow("gereedschap nodig");
    await buyItem(ctx, { playerId, itemId: "schroevendraaier", key: key() });
    await expect(stealCar(ctx, { playerId, key: key() })).resolves.toMatchObject({ tone: "goed" });
    await expect(stealCar(ctx, { playerId, key: key() })).rejects.toThrow("Wacht nog 5:00");
    const car = await db.car.findFirstOrThrow();
    expect(car).toMatchObject({ modelId: "duin", damage: 5, country: "Nederland" });
    await handleCar(ctx, { playerId, carId: car.id, what: "repair", key: key() });
    expect(await many(10, () => handleCar(ctx, { playerId, carId: car.id, what: "sell", key: key() }))).toBe(1);
    expect((await balances(playerId)).cash).toBe(500n - 250n - 18n + 450n);
  });

  it("niet van een ander en niet vanuit een ander land", async () => {
    const { ctx } = testCtx();
    const a = await newPlayer(ctx, "Anna");
    const b = await newPlayer(ctx, "Bram");
    await give(ctx, a.playerId, 10_000n);
    await buyCar(ctx, { playerId: a.playerId, modelId: "duin", key: key() });
    const car = await db.car.findFirstOrThrow();
    await expect(handleCar(ctx, { playerId: b.playerId, carId: car.id, what: "sell", key: key() })).rejects.toThrow("niet meer");
    await travel(ctx, { playerId: a.playerId, country: "Spanje", key: key() });
    await expect(handleCar(ctx, { playerId: a.playerId, carId: car.id, what: "sell", key: key() })).rejects.toThrow("staat in Nederland");
  });
});

it("gijzelen heeft een eigen wachttijd van 5 minuten", async () => {
  const { ctx, forward } = testCtx("win");
  const { playerId } = await newPlayer(ctx, "Anna");
  const kidnap = () => commitCrime(ctx, { playerId, crimeId: "winkelier", kind: "kidnap", key: key() });
  await kidnap();
  await commitCrime(ctx, { playerId, crimeId: "markt", key: key() });
  await expect(kidnap()).rejects.toThrow("Wacht nog 5:00");
  await expect(commitCrime(ctx, { playerId, crimeId: "winkelier", key: key() })).rejects.toThrow("Kies een misdaad");
  forward(300);
  await expect(kidnap()).resolves.toMatchObject({ tone: "goed" });
});

describe("gevangenis", () => {
  const jail = (ctx: Ctx, playerId: string) =>
    db.jailStay.create({ data: { playerId, reason: "Test", startedAt: ctx.now(), until: new Date(ctx.now().getTime() + 60_000) } });

  it("uitkopen kost één keer geld, ook met tien helpers tegelijk", async () => {
    const { ctx } = testCtx();
    const a = await newPlayer(ctx, "Anna");
    const b = await newPlayer(ctx, "Bram");
    await give(ctx, a.playerId, 100_000n);
    await jail(ctx, b.playerId);
    const help = () => helpPrisoner(ctx, { playerId: a.playerId, targetId: b.playerId, how: "buyout", key: key() });
    expect(await many(10, help)).toBe(1);
    expect((await balances(a.playerId)).cash).toBe(100_500n - 3_000n);
    await expect(help()).rejects.toThrow("al vrij");
  });

  it("uitbreken: gelukt geeft ervaring, mislukt geeft straf, vanuit de cel kan niet", async () => {
    const win = testCtx("win").ctx;
    const lose = testCtx("lose").ctx;
    const a = await newPlayer(win, "Anna");
    const b = await newPlayer(win, "Bram");
    await jail(win, b.playerId);
    const go = (ctx: Ctx, from: string, to: string) => helpPrisoner(ctx, { playerId: from, targetId: to, how: "breakout", key: key() });
    await expect(go(win, b.playerId, a.playerId)).rejects.toThrow("gevangenis");
    await expect(go(win, a.playerId, b.playerId)).resolves.toMatchObject({ tone: "goed" });
    expect((await db.player.findUniqueOrThrow({ where: { id: a.playerId } })).breakoutBp).toBe(200);
    await jail(win, b.playerId);
    await expect(go(lose, a.playerId, b.playerId)).resolves.toMatchObject({ tone: "slecht" });
    expect(await db.jailStay.count({ where: { playerId: a.playerId, until: { gt: win.now() } } })).toBe(1);
  });
});

describe("reizen en smokkelen", () => {
  it("reizen: 75 minuten wachten, met vliegtuig korter", async () => {
    const { ctx, forward } = testCtx();
    const { playerId } = await newPlayer(ctx, "Anna");
    await give(ctx, playerId, 1_000_000n);
    const go = (country: string) => travel(ctx, { playerId, country, key: key() });
    await go("Spanje");
    await expect(go("Italië")).rejects.toThrow("1:15:00");
    forward(75 * 60);
    await buyItem(ctx, { playerId, itemId: "vliegtuig4", key: key() });
    await expect(buyItem(ctx, { playerId, itemId: "vliegtuig4", key: key() })).rejects.toThrow("heb je al");
    expect((await go("Italië")).message).toContain("30:00");
    await expect(go("Atlantis")).rejects.toThrow("Kies een land");
  });

  it("houdt zich aan de limiet, ook gelijktijdig, en telt één keer per uur mee voor rang", async () => {
    const { ctx, forward } = testCtx();
    const { playerId } = await newPlayer(ctx, "Anna");
    await give(ctx, playerId, 100_000n);
    await db.player.update({ where: { id: playerId }, data: { rankPoints: 40 } }); // Picciotto: 5 drank
    const trade = (what: "buy" | "sell", amount = "1") => smuggle(ctx, { playerId, goodId: "bier", amount, what, key: key() });
    expect(await many(12, () => trade("buy"))).toBe(5);
    await expect(trade("buy")).rejects.toThrow("nog 0 drank");
    expect(await many(12, () => trade("sell"))).toBe(5);
    const points = async () => (await db.player.findUniqueOrThrow({ where: { id: playerId } })).rankPoints;
    expect(await points()).toBe(52);
    forward(3_600);
    await trade("buy");
    await trade("sell");
    expect(await points()).toBe(64);
    await expect(trade("buy", "-3")).rejects.toThrow("aantal");
    await expect(trade("buy", "1.5")).rejects.toThrow("aantal");
  });

  it("prijzen zijn een uur vast en gelijk voor iedereen", async () => {
    const { ctx, forward } = testCtx();
    const live = { ...ctx, rng: (max: number) => Math.floor(Math.random() * max) };
    const [a, b] = await Promise.all([currentPrices(live), currentPrices(live)]);
    expect(a("Spanje", "xtc")).toBe(b("Spanje", "xtc"));
    forward(3_600);
    await currentPrices(live);
    expect(await db.smugglePrice.count()).toBe(2 * 48);
  });
});

it("pimpen: ophalen betaalt elk uur één keer uit", async () => {
  const { ctx, forward } = testCtx("lose"); // hoogste aantal: 5
  const { playerId } = await newPlayer(ctx, "Anna");
  await pimp(ctx, { playerId, key: key() });
  await placeWindows(ctx, { playerId, windows: "2", key: key() });
  await expect(placeWindows(ctx, { playerId, windows: "6", key: key() })).rejects.toThrow("maar 5");
  forward(2 * 3_600);
  expect(await many(10, () => collectPimpIncome(ctx, { playerId, key: randomUUID() }))).toBe(1);
  expect((await balances(playerId)).cash).toBe(500n + 2n * (3n * 15n + 2n * 20n));
});
