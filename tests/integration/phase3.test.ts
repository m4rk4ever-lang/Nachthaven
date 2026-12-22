import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FACTORY, POLICE } from "@/config/balance";
import { buyOffBounty, openBounties, placeBounty, revealBounty } from "@/server/bounty";
import { buyItem } from "@/server/cars";
import { attack, buyBullets, detectiveReports, hireDetective, murder, practice, shootPolice } from "@/server/combat";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { runDueJobs } from "@/server/jobs";
import { post, prepareSystemAccounts } from "@/server/ledger";
import { buyHome, buyProtection, comeOut, heal, hide, hireGuard, setHeir } from "@/server/safety";
import { travel } from "@/server/trade";
import { balances, clearDatabase, key, ledgerProblems, newPlayer, testCtx } from "./helpers";

beforeEach(clearDatabase);
afterEach(async () => expect(await ledgerProblems()).toEqual([]));

const give = async (ctx: Ctx, playerId: string, amount: bigint, kind: "CASH" | "BANK" = "CASH") => {
  await prepareSystemAccounts();
  await db.$transaction((tx) => post(tx, ctx.now(), "TEST", [{ account: { system: "BRON_START" }, amount: -amount }, { account: { playerId, kind }, amount }]));
};
const set = (id: string, data: Parameters<typeof db.player.update>[0]["data"]) => db.player.update({ where: { id }, data });
const get = (id: string) => db.player.findUniqueOrThrow({ where: { id } });
const total = async () => (await db.account.aggregate({ _sum: { balance: true }, where: { kind: { not: "SYSTEM" } } }))._sum.balance;
const succeeded = async (jobs: Promise<unknown>[]) => (await Promise.allSettled(jobs)).filter((r) => r.status === "fulfilled").length;

/** Twee spelers zonder nieuwkomersbescherming. */
async function pair(ctx: Ctx) {
  const a = (await newPlayer(ctx, "Anna")).playerId;
  const b = (await newPlayer(ctx, "Bram")).playerId;
  await db.player.updateMany({ data: { newcomerUntil: null } });
  return { a, b };
}

describe("attack", () => {
  it("alleen op spelers onder je, daarna is het doelwit 30 minuten beschermd", async () => {
    const { ctx, forward } = testCtx("win");
    const { a, b } = await pair(ctx);
    const go = () => attack(ctx, { playerId: a, targetName: "bram", key: key() });
    await expect(go()).rejects.toThrow("niet onder je");
    await give(ctx, a, 6_000n);
    await buyItem(ctx, { playerId: a, itemId: "pistool", key: key() });
    expect((await get(a)).power).toBe(66);
    await expect(go()).resolves.toMatchObject({ tone: "goed" });
    expect((await balances(b)).cash).toBe(400n); // 20% van $500
    expect((await balances(a)).cash).toBe(600n);
    await expect(go()).rejects.toThrow("bescherming");
    forward(30 * 60);
    await expect(go()).resolves.toMatchObject({ tone: "goed" });
  });

  it("tien aanvallers tegelijk: er lukt er één", async () => {
    const { ctx } = testCtx("win");
    const { b } = await pair(ctx);
    const gang = await Promise.all(Array.from({ length: 10 }, (_, i) => newPlayer(ctx, `Dief${i}`)));
    for (const g of gang) await set(g.playerId, { power: 10 });
    expect(await succeeded(gang.map((g) => attack(ctx, { playerId: g.playerId, targetName: "Bram", key: key() })))).toBe(1);
    expect((await balances(b)).cash).toBe(400n);
  });

  it("nieuwkomers en onderduikers zijn veilig; onderduiken blokkeert ook jezelf", async () => {
    const { ctx } = testCtx("win");
    const { a, b } = await pair(ctx);
    await set(a, { power: 100, bullets: 1_000 });
    await give(ctx, b, 50_000n);
    await hide(ctx, { playerId: b, hours: "2", key: key() });
    await expect(attack(ctx, { playerId: a, targetName: "Bram", key: key() })).rejects.toThrow("ondergedoken");
    await expect(murder(ctx, { playerId: a, targetName: "Bram", bullets: "500", key: key() })).rejects.toThrow("niet vinden");
    await expect(travel(ctx, { playerId: b, country: "Spanje", key: key() })).rejects.toThrow("ondergedoken");
    await comeOut(ctx, { playerId: b, key: key() });
    await expect(hide(ctx, { playerId: b, hours: "2", key: key() })).rejects.toThrow("Wacht");
    await newPlayer(ctx, "Nieuw");
    await expect(attack(ctx, { playerId: a, targetName: "Nieuw", key: key() })).rejects.toThrow("nieuwkomer");
  });
});

describe("moord en dood", () => {
  it("verdeelt het geld volgens testament en 80%, en wist wat gewist moet worden", async () => {
    const { ctx } = testCtx("win");
    const { a, b } = await pair(ctx);
    const c = (await newPlayer(ctx, "Cor")).playerId;
    await give(ctx, b, 199_500n);
    await give(ctx, b, 1_000_000n, "BANK");
    await setHeir(ctx, { playerId: b, name: "Cor", key: key() });
    await db.car.create({ data: { playerId: b, modelId: "duin", damage: 0, country: "Nederland", createdAt: ctx.now() } });
    await db.pimpState.create({ data: { playerId: b, street: 7, settledAt: ctx.now() } });
    await set(a, { bullets: 1_000 });
    await set(b, { power: 77, rankPoints: 12, home: "zolder", guards: 2 });
    const before = await total();
    // 100 basis x 1,2 x 1,3 x 1,077 (77 power tegen 0) = 169
    const shots = Array.from({ length: 5 }, () => murder(ctx, { playerId: a, targetName: "Bram", bullets: "169", key: key() }));
    expect(await succeeded(shots)).toBe(1);
    expect((await balances(a)).cash).toBe(500n + 840_000n);
    expect((await balances(c)).bank).toBe(150_000n);
    expect(await balances(b)).toEqual({ cash: 0n, bank: 0n });
    expect(before! - (await total())!).toBe(210_000n);
    expect(await get(b)).toMatchObject({ rankPoints: 0, power: 77, home: "geen", guards: 0, health: 100, deaths: 1 });
    expect(await db.car.count()).toBe(0);
    expect((await db.pimpState.findFirstOrThrow()).street).toBe(7);
    expect((await get(a)).bullets).toBe(831);
  });

  it("te weinig kogels verwondt, en maakt een tweede poging goedkoper", async () => {
    const { ctx, forward } = testCtx("win");
    const { a, b } = await pair(ctx);
    await set(a, { bullets: 60 });
    await expect(murder(ctx, { playerId: a, targetName: "Bram", bullets: "25", key: key() })).resolves.toMatchObject({ tone: "slecht" });
    expect((await get(b)).health).toBe(50);
    await expect(murder(ctx, { playerId: a, targetName: "Bram", bullets: "25", key: key() })).rejects.toThrow("30:00");
    forward(1_800);
    await expect(murder(ctx, { playerId: a, targetName: "Bram", bullets: "25", key: key() })).resolves.toMatchObject({ tone: "goed" });
  });

  it("niet op admins, hogere rangen of in een ander land", async () => {
    const { ctx } = testCtx("win");
    const { a, b } = await pair(ctx);
    await set(a, { bullets: 1_000 });
    const go = () => murder(ctx, { playerId: a, targetName: "Bram", bullets: "500", key: key() });
    await set(b, { country: "Spanje" });
    await expect(go()).rejects.toThrow("niet vinden");
    await set(b, { country: "Nederland", rankPoints: 40 });
    await expect(go()).rejects.toThrow("twee of meer");
    const { userId } = await set(b, { rankPoints: 0 });
    await db.user.update({ where: { id: userId }, data: { role: "ADMIN" } });
    await expect(go()).rejects.toThrow("beheerders");
    await expect(murder(ctx, { playerId: a, targetName: "Bram", bullets: "-5", key: key() })).rejects.toThrow("aantal");
    expect((await get(a)).bullets).toBe(1_000);
  });

  it("elkaar tegelijk neerschieten geeft geen deadlock", async () => {
    const { ctx } = testCtx("win");
    const { a, b } = await pair(ctx);
    await setHeir(ctx, { playerId: a, name: "Bram", key: key() });
    await setHeir(ctx, { playerId: b, name: "Anna", key: key() });
    await db.player.updateMany({ data: { bullets: 100 } });
    const shoot = (playerId: string, targetName: string) => murder(ctx, { playerId, targetName, bullets: "50", key: key() });
    expect(await succeeded([shoot(a, "Bram"), shoot(b, "Anna")])).toBe(1); // de dode heeft geen kogels meer
  });
});

describe("premies", () => {
  it("anoniem kost 25% extra, naam pas na betalen zichtbaar, uitbetaling bij moord", async () => {
    const { ctx } = testCtx("win");
    const { a, b } = await pair(ctx);
    const c = (await newPlayer(ctx, "Cor")).playerId;
    await give(ctx, a, 12_000n);
    await give(ctx, c, 30_000n);
    await placeBounty(ctx, { playerId: a, targetName: "Bram", amount: "10.000", anonymous: true, key: key() });
    expect((await balances(a)).cash).toBe(0n);
    const [bounty] = await openBounties(c);
    expect(bounty!.placer).toBeNull();
    await revealBounty(ctx, { playerId: c, id: bounty!.id, key: key() });
    expect((await openBounties(c))[0]!.placer).toBe("Anna");
    expect((await openBounties(b))[0]!.placer).toBeNull();
    await set(c, { bullets: 50 });
    const cash = (await balances(c)).cash;
    await murder(ctx, { playerId: c, targetName: "Bram", bullets: "50", key: key() });
    expect((await balances(c)).cash).toBe(cash + 400n + 10_000n);
    expect(await openBounties(c)).toEqual([]);
  });

  it("afkopen kost 2x, kan één keer en alleen door het doelwit", async () => {
    const { ctx } = testCtx("win");
    const { a, b } = await pair(ctx);
    await give(ctx, a, 10_000n);
    await give(ctx, b, 100_000n);
    await placeBounty(ctx, { playerId: a, targetName: "Bram", amount: "10000", anonymous: false, key: key() });
    const { id } = (await openBounties(b))[0]!;
    await expect(buyOffBounty(ctx, { playerId: a, id, key: key() })).rejects.toThrow("op jezelf");
    expect(await succeeded(Array.from({ length: 8 }, () => buyOffBounty(ctx, { playerId: b, id, key: key() })))).toBe(1);
    expect((await balances(b)).cash).toBe(80_500n);
    expect((await balances(a)).bank).toBe(10_000n);
  });
});

it("detective verraadt niets vooraf, volgt 2 uur en ziet verhuizing", async () => {
  const { ctx, forward } = testCtx("win"); // vindt na 10 minuten
  const { a, b } = await pair(ctx);
  await give(ctx, a, 50_000n);
  await hireDetective(ctx, { playerId: a, targetName: "Bram", hours: "1", key: key() });
  const report = async () => (await detectiveReports(a, ctx.now()))[0];
  expect(await report()).toMatchObject({ state: "searching", country: null });
  forward(600);
  await set(b, { country: "Italië" });
  expect(await report()).toMatchObject({ state: "found", country: "Italië" });
  forward(2 * 3_600);
  expect((await report())?.country ?? null).toBeNull();
  await expect(hireDetective(ctx, { playerId: a, targetName: "Bram", hours: "5", key: key() })).rejects.toThrow("1 tot 4");
});

it("kogelfabriek: produceert per ronde, verkoopt nooit meer dan de voorraad", async () => {
  const { ctx, forward } = testCtx("win");
  const { a } = await pair(ctx);
  await give(ctx, a, 100_000n);
  forward(120);
  await runDueJobs(ctx);
  forward(600);
  await runDueJobs(ctx); // haalt twee rondes in
  expect((await db.bulletFactory.findUniqueOrThrow({ where: { country: "Nederland" } })).stock).toBe(3 * FACTORY.perRound);
  expect(await succeeded(Array.from({ length: 10 }, () => buyBullets(ctx, { playerId: a, amount: "280", key: key() })))).toBe(4);
  expect((await get(a)).bullets).toBe(4 * 280);
  await practice(ctx, { playerId: a, key: key() });
  expect(await get(a)).toMatchObject({ bullets: 1_110, murderBp: 100 });
});

it("politie: vast aantal agenten per kwartier voor iedereen samen", async () => {
  const { ctx, forward } = testCtx("win");
  const { a, b } = await pair(ctx);
  await db.player.updateMany({ data: { bullets: 1_000 } });
  const go = (id: string) => shootPolice(ctx, { playerId: id, key: key() });
  expect(await succeeded(Array.from({ length: 16 }, (_, i) => go(i % 2 ? a : b)))).toBe(POLICE.agents);
  await expect(go(a)).rejects.toThrow("geen agenten");
  forward(900);
  await expect(go(a)).resolves.toMatchObject({ tone: "goed" });
});

it("winkel: 100 stuks in één keer, precies betaald en nooit meer dan je hebt", async () => {
  const { ctx } = testCtx();
  const { a } = await pair(ctx);
  await give(ctx, a, 149_500n);
  const buy = (amount: string) => buyItem(ctx, { playerId: a, itemId: "mes", amount, key: key() });
  await buy("100");
  expect((await balances(a)).cash).toBe(0n);
  expect((await get(a)).power).toBe(1_600);
  expect((await db.item.findFirstOrThrow({ where: { playerId: a, itemId: "mes" } })).quantity).toBe(100);
  await expect(buy("1")).rejects.toThrow("niet genoeg contant");
  for (const bad of ["0", "-1", "1,5", "10.001", "x"]) await expect(buy(bad)).rejects.toThrow();
});

it("ziekenhuis, bescherming, woning en lijfwachten", async () => {
  const { ctx } = testCtx("win");
  const { a } = await pair(ctx);
  await give(ctx, a, 1_000_000n);
  await set(a, { health: 40 });
  await heal(ctx, { playerId: a, key: key() });
  await expect(heal(ctx, { playerId: a, key: key() })).rejects.toThrow("gezond");
  await buyProtection(ctx, { playerId: a, key: key() });
  await buyHome(ctx, { playerId: a, homeId: "penthouse", key: key() });
  await expect(buyHome(ctx, { playerId: a, homeId: "zolder", key: key() })).rejects.toThrow("al even veilig");
  expect(await succeeded(Array.from({ length: 14 }, () => hireGuard(ctx, { playerId: a, key: key() })))).toBe(10);
  expect((await balances(a)).cash).toBe(1_000_500n - 6_000n - 5_000n - 400_000n - 200_000n);
});
