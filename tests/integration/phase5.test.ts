import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CASINO, LOTTERY } from "@/config/balance";
import { runBotGroups } from "@/server/bot-groups";
import { runBots } from "@/server/bots";
import { handleCar } from "@/server/cars";
import { buyObject, buyTickets, play, playHand, setMaxBet, visibleHand } from "@/server/casino";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { runDueJobs } from "@/server/jobs";
import { post, prepareSystemAccounts } from "@/server/ledger";
import { getReady, joinLobby, leaveLobby, openLobby, startLobby } from "@/server/lobby";
import { accept, challenge, streetRace, tuneCar, withdraw } from "@/server/race";
import { balances, clearDatabase, key, ledgerProblems, newPlayer, testCtx } from "./helpers";

beforeEach(clearDatabase);
afterEach(async () => expect(await ledgerProblems()).toEqual([]));

const give = async (ctx: Ctx, playerId: string, amount: bigint, kind: "CASH" | "BANK" = "CASH") => {
  await prepareSystemAccounts();
  await db.$transaction((tx) => post(tx, ctx.now(), "TEST", [{ account: { system: "BRON_START" }, amount: -amount }, { account: { playerId, kind }, amount }]));
};
const ok = async (jobs: Promise<unknown>[]) => (await Promise.allSettled(jobs)).filter((r) => r.status === "fulfilled").length;
const people = async (ctx: Ctx, ...names: string[]) => {
  const ids = [];
  for (const n of names) {
    const { playerId } = await newPlayer(ctx, n);
    await give(ctx, playerId, 999_500n);
    ids.push(playerId);
  }
  await db.player.updateMany({ data: { bullets: 1_000 } });
  return ids as [string, string, string, string, string];
};
const car = (ctx: Ctx, playerId: string, modelId = "noorderlicht") => db.car.create({ data: { playerId, modelId, damage: 0, country: "Nederland", createdAt: ctx.now() } });
const vault = async (code: string) => (await db.ledgerEntry.aggregate({ _sum: { amount: true }, where: { account: { code } } }))._sum.amount ?? 0n;

describe("casino", () => {
  it("weigert te hoge, te lage en ongedekte inzetten", async () => {
    const { ctx } = testCtx("win");
    const [a] = await people(ctx, "Anna");
    const go = (bet: string, game = "fruit", pick = "") => play(ctx, { playerId: a, game, bet, pick, key: key() });
    await expect(go("9")).rejects.toThrow("minimaal");
    await expect(go("1.000.001")).rejects.toThrow("maximale inzet");
    await expect(go("1.000.000", "roulette", "37")).rejects.toThrow("Kies een nummer");
    await expect(go("100", "poker2")).rejects.toThrow("bestaat niet");
    await go("1.000.000"); // drie kersen: 5x
    expect((await balances(a)).cash).toBe(5_000_000n);
  });

  it("20 gokjes tegelijk met geld voor één: nooit onder nul", async () => {
    const { ctx } = testCtx("lose");
    const { playerId } = await newPlayer(ctx, "Anna");
    expect(await ok(Array.from({ length: 20 }, () => play(ctx, { playerId, game: "number", bet: "500", pick: "1", key: key() })))).toBe(1);
    expect((await balances(playerId)).cash).toBe(0n);
  });

  it("eigenaar ontvangt en betaalt, stelt het maximum in en moet winst kunnen dekken", async () => {
    const lose = testCtx("lose").ctx;
    const win = testCtx("win").ctx;
    const [a, b] = await people(lose, "Anna", "Bram");
    await give(lose, b, CASINO.objectPrice + 100_000n, "BANK");
    expect(await ok(Array.from({ length: 5 }, () => buyObject(lose, { playerId: b, game: "number", key: key() })))).toBe(1);
    const bet = (ctx: Ctx, amount: string, playerId = a) => play(ctx, { playerId, game: "number", bet: amount, pick: ctx === win ? "1" : "2", key: key() });
    await expect(bet(lose, "100", b)).rejects.toThrow("eigen casino");
    await expect(bet(lose, "50.000")).rejects.toThrow("te weinig geld");
    await setMaxBet(lose, { playerId: b, game: "number", amount: "10.000", key: key() });
    await expect(bet(lose, "10.001")).rejects.toThrow("maximale inzet is $10.000");
    await bet(lose, "10.000");
    expect((await balances(b)).bank).toBe(110_000n);
    await bet(win, "10.000");
    expect((await balances(b)).bank).toBe(30_000n);
    expect((await db.casinoObject.findFirstOrThrow()).profit).toBe(-70_000n);
  });

  it("blackjack: kaart van het huis blijft geheim, inzet en winst staan in de kluis", async () => {
    let next = [8, 7, 6, 5]; // speler 10+9, huis 8+7
    const base = testCtx().ctx;
    const ctx: Ctx = { ...base, rng: (max) => (next.length > 0 ? next.shift()! : max - 1) };
    const [a, b] = await people(ctx, "Anna", "Bram");
    await give(ctx, b, CASINO.objectPrice + 1_000_000n, "BANK");
    await buyObject(ctx, { playerId: b, game: "blackjack", key: key() });
    await play(ctx, { playerId: a, game: "blackjack", bet: "1000", pick: "", key: key() });
    expect(await vault("KLUIS_CASINO")).toBe(5_000n);
    expect((await visibleHand(a))!.dealer).toHaveLength(1);
    await expect(play(ctx, { playerId: a, game: "blackjack", bet: "1000", pick: "", key: key() })).rejects.toThrow("lopende hand");
    next = [2]; // huis pakt een vier: 19 tegen 19
    const stands = await Promise.allSettled(Array.from({ length: 5 }, () => playHand(ctx, { playerId: a, move: "stand", hold: [], key: key() })));
    expect(stands.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await balances(a)).cash).toBe(1_000_000n);
    expect((await balances(b)).bank).toBe(1_000_000n);
    expect(await vault("KLUIS_CASINO")).toBe(0n);
  });

  it("loterij: trekt één winnaar per dag en keert 90% uit", async () => {
    const { ctx, forward } = testCtx("win");
    const [a, b] = await people(ctx, "Anna", "Bram");
    forward(120);
    await runDueJobs(ctx);
    await buyTickets(ctx, { playerId: a, amount: "10", key: key() });
    await buyTickets(ctx, { playerId: b, amount: "30", key: key() });
    await expect(buyTickets(ctx, { playerId: a, amount: String(LOTTERY.maxTickets), key: key() })).rejects.toThrow("per trekking");
    forward(86_400);
    await runDueJobs(ctx);
    await runDueJobs(ctx);
    const prizes = (await balances(a)).bank + (await balances(b)).bank;
    expect(prizes).toBe(36_000n);
    expect(await vault("KLUIS_LOTERIJ")).toBe(0n);
  });
});

describe("georganiseerde misdaad", () => {
  const setup = async (ctx: Ctx) => {
    const ids = await people(ctx, "Leider", "Wapen", "Code", "Rijder");
    const [leader, weapons, code, driver] = ids;
    const wheels = await car(ctx, driver);
    await openLobby(ctx, { playerId: leader, kind: "ORGANIZED", key: key() });
    const { id } = await db.lobby.findFirstOrThrow();
    const join = (playerId: string, role: string) => joinLobby(ctx, { playerId, id, role, key: key() });
    await join(weapons, "WEAPONS");
    await expect(join(code, "WEAPONS")).rejects.toThrow("al bezet");
    await join(code, "CODE");
    await join(driver, "DRIVER");
    const ready = (playerId: string, choice: Record<string, string> = {}) => getReady(ctx, { playerId, choice, key: key() });
    await expect(ready(weapons, { rifles: "3", bullets: "10" })).rejects.toThrow("1 tot 2 geweren");
    await expect(ready(weapons, { rifles: "1", bullets: "201" })).rejects.toThrow("1 tot 200 kogels");
    const start = (shares: string[] = []) => startLobby(ctx, { playerId: leader, shares, key: key() });
    await expect(start()).rejects.toThrow("Nog niet gereed");
    await ready(leader);
    await ready(weapons, { rifles: "2", bullets: "200" });
    await ready(code, { tool: "machine" });
    await ready(driver, { carId: wheels.id });
    return { ids, start, wheels };
  };

  it("rekent de kosten uit de opdracht af en verdeelt de buit precies", async () => {
    const { ctx } = testCtx("win");
    const { ids, start } = await setup(ctx);
    await expect(start(["50", "50", "10", "10"])).rejects.toThrow("100%");
    expect(await ok(Array.from({ length: 6 }, () => start(["70", "10", "10", "10"])))).toBe(1);
    const loot = (250_000n * 13n) / 10n;
    const cash = await Promise.all(ids.slice(0, 4).map(async (id) => (await balances(id)).cash));
    expect(cash).toEqual([
      1_000_000n - 25_000n + (loot * 70n) / 100n, 1_000_000n - 50_000n + loot / 10n, 1_000_000n - 40_000n + loot / 10n, 1_000_000n + loot / 10n,
    ]);
    expect((await db.player.findUniqueOrThrow({ where: { id: ids[1] } })).bullets).toBe(800);
    expect(await db.lobbyMember.count()).toBe(0);
    await openLobby(ctx, { playerId: ids[0], kind: "ORGANIZED", key: key() });
    expect(await db.cooldown.count({ where: { action: "organizedCrime" } })).toBe(4);
  });

  it("één deelnemer zonder geld houdt alles tegen: niemand betaalt", async () => {
    const { ctx } = testCtx("win");
    const { ids, start } = await setup(ctx);
    await play(testCtx("lose").ctx, { playerId: ids[2], game: "number", bet: "990000", pick: "1", key: key() });
    await expect(start()).rejects.toThrow("Code heeft niet genoeg contant geld");
    expect((await balances(ids[0])).cash).toBe(1_000_000n);
    expect(await db.cooldown.count({ where: { action: "organizedCrime" } })).toBe(0);
    await leaveLobby(ctx, { playerId: ids[0], key: key() });
    expect(await db.lobby.count()).toBe(0);
  });
});

it("heroic battle en circuit: de inzet wisselt van eigenaar, er ontstaat niets", async () => {
  const { ctx } = testCtx("win");
  const ids = (await people(ctx, "A1a", "B1b", "C1c", "D1d")).slice(0, 4);
  const total = async () => (await db.account.aggregate({ _sum: { balance: true }, where: { kind: { not: "SYSTEM" } } }))._sum.balance;
  const before = await total();
  for (const [kind, role] of [["BATTLE", "FIGHTER"], ["CIRCUIT", "RACER"]] as const) {
    const cars = await Promise.all(ids.map((id) => car(ctx, id)));
    await openLobby(ctx, { playerId: ids[0]!, kind, stake: "10.001", key: key() });
    const { id } = await db.lobby.findFirstOrThrow({ where: { doneAt: null } });
    for (const p of ids.slice(1)) await joinLobby(ctx, { playerId: p, id, role, key: key() });
    for (const [i, p] of ids.entries()) await getReady(ctx, { playerId: p, choice: { carId: cars[i]!.id }, key: key() });
    await startLobby(ctx, { playerId: ids[0]!, shares: [], key: key() });
  }
  expect(await total()).toBe(before);
  expect(await vault("KLUIS_UITDAGING")).toBe(0n);
});

describe("races en handjedruk", () => {
  it("handjedruk: tien spelers nemen dezelfde uitdaging aan, één wint of verliest", async () => {
    const { ctx } = testCtx("win");
    const [a] = await people(ctx, "Anna");
    const others = await people(ctx, ...Array.from({ length: 10 }, (_, i) => `Tegen${i}`));
    await challenge(ctx, { playerId: a, kind: "ARM", amount: "3", carId: "", forCar: false, key: key() });
    expect((await balances(a)).cash).toBe(900_000n);
    const { id } = await db.challenge.findFirstOrThrow();
    expect(await ok(others.map((playerId) => accept(ctx, { playerId, id, carId: "", key: key() })))).toBe(1);
    expect(await vault("KLUIS_UITDAGING")).toBe(0n);
    await expect(challenge(ctx, { playerId: a, kind: "ARM", amount: "8", carId: "", forCar: false, key: key() })).rejects.toThrow("klasse");
  });

  it("race om de auto: de auto wisselt van eigenaar en is tot die tijd geblokkeerd", async () => {
    const { ctx } = testCtx("win");
    const [a, b] = await people(ctx, "Anna", "Bram");
    const [mine, theirs] = [await car(ctx, a), await car(ctx, b, "duin")];
    await challenge(ctx, { playerId: a, kind: "RACE", amount: "", carId: mine.id, forCar: true, key: key() });
    await expect(handleCar(ctx, { playerId: a, carId: mine.id, what: "sell", key: key() })).rejects.toThrow("ingezet");
    const { id } = await db.challenge.findFirstOrThrow();
    await accept(ctx, { playerId: b, id, carId: theirs.id, key: key() });
    expect(await db.car.count({ where: { playerId: b } })).toBe(2);
    expect(await db.car.count({ where: { playerId: a } })).toBe(0);
  });

  it("intrekken geeft de inzet terug, verlopen uitdagingen ook", async () => {
    const { ctx, forward } = testCtx("win");
    const [a] = await people(ctx, "Anna");
    const open = () => challenge(ctx, { playerId: a, kind: "ARM", amount: "0", carId: "", forCar: false, key: key() });
    await open();
    await withdraw(ctx, { playerId: a, id: (await db.challenge.findFirstOrThrow()).id, key: key() });
    await open();
    forward(25 * 3_600);
    await runDueJobs(ctx);
    expect(await db.challenge.count()).toBe(0);
    expect((await balances(a)).cash).toBe(1_000_000n);
  });

  it("straatrace en tunen", async () => {
    const { ctx } = testCtx("win");
    const [a] = await people(ctx, "Anna");
    const c = await car(ctx, a, "polder");
    await streetRace(ctx, { playerId: a, carId: c.id, amount: "1000", key: key() });
    await tuneCar(ctx, { playerId: a, carId: c.id, part: "engine", key: key() });
    expect((await balances(a)).cash).toBe(1_001_000n - 600n);
    await expect(tuneCar(ctx, { playerId: a, carId: c.id, part: "playerId", key: key() })).rejects.toThrow("niet tunen");
  });
});

it("bots vullen de lobby van een echte speler", async () => {
  const { ctx } = testCtx("lose");
  await runBots(ctx);
  await db.account.updateMany({ where: { kind: "CASH" }, data: { balance: 0n } });
  await db.$executeRaw`TRUNCATE "LedgerEntry", "LedgerTransaction" CASCADE`;
  for (const p of await db.player.findMany({ take: 40, orderBy: { id: "asc" } })) await give(ctx, p.id, 200_000n);
  await db.player.updateMany({ data: { bullets: 500 } });
  const { playerId } = await newPlayer(ctx, "Mens");
  await give(ctx, playerId, 100_000n);
  await db.player.updateMany({ where: { id: playerId }, data: { bullets: 500 } });
  await openLobby(ctx, { playerId, kind: "ORGANIZED", key: key() });
  let n = 0;
  const spread: Ctx = { ...ctx, rng: (max) => (n++ * 7) % max };
  for (let i = 0; i < 25; i++) await runBotGroups(spread);
  const lobby = await db.lobby.findFirstOrThrow({ where: { leaderName: "Mens" }, include: { members: true } });
  expect(lobby.members).toHaveLength(4);
  await getReady(ctx, { playerId, choice: {}, key: key() });
  await expect(startLobby(ctx, { playerId, shares: [], key: key() })).resolves.toBeTruthy();
});
