import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BOTS, FAMILY } from "@/config/balance";
import { energyPerHour, splitFamilyMoney, wagePerMember, warDamage } from "@/game/family";
import { runBots } from "@/server/bots";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import {
  applyToFamily, attackFamily, build, crushCar, depositToFamily, disbandFamily, foundFamily, handleApplication, leaveFamily, manageMember, payMember, postOnForum, setWage,
} from "@/server/family";
import { runDueJobs } from "@/server/jobs";
import { post, prepareSystemAccounts } from "@/server/ledger";
import { balances, clearDatabase, key, ledgerProblems, newPlayer, testCtx } from "./helpers";

beforeEach(clearDatabase);
afterEach(async () => expect(await ledgerProblems()).toEqual([]));

const give = async (ctx: Ctx, account: { playerId: string; kind: "CASH" | "BANK" } | { familyId: string }, amount: bigint) => {
  await prepareSystemAccounts();
  await db.$transaction((tx) => post(tx, ctx.now(), "TEST", [{ account: { system: "BRON_START" }, amount: -amount }, { account, amount }]));
};
const ok = async (jobs: Promise<unknown>[]) => (await Promise.allSettled(jobs)).filter((r) => r.status === "fulfilled").length;
const family = (name: string) => db.family.findFirstOrThrow({ where: { name }, include: { account: true, members: true } });

async function founder(ctx: Ctx, name: string, familyName: string) {
  const { playerId } = await newPlayer(ctx, name, { verified: true });
  await db.player.update({ where: { id: playerId }, data: { rankPoints: 100 } });
  await give(ctx, { playerId, kind: "CASH" }, FAMILY.price);
  await foundFamily(ctx, { playerId, name: familyName, key: key() });
  return playerId;
}
async function member(ctx: Ctx, name: string, owner: string, familyName: string) {
  const { playerId } = await newPlayer(ctx, name, { verified: true });
  await applyToFamily(ctx, { playerId, name: familyName, key: key() });
  await handleApplication(ctx, { playerId: owner, id: playerId, accept: true, key: key() });
  return playerId;
}

describe("regels", () => {
  const empty = { houses: 1, walls: 0, shares: 0, labs: 0, coffeeshops: 0, crusher: 0, energy: 100 };
  it("schade gaat door muren, huizen, aandelen en dan energie", () => {
    expect(warDamage({ ...empty, walls: 5 }, 500)).toMatchObject({ lost: { walls: 2, houses: 0 }, fallen: false });
    expect(warDamage({ ...empty, walls: 1, shares: 1 }, 250 + 1_500 + 500 + 1_000).fallen).toBe(true);
    expect(warDamage({ ...empty, walls: 1, shares: 1 }, 250 + 1_500 + 500 + 999).fallen).toBe(false);
    // Kogels blijven steken in een muur die blijft staan.
    expect(warDamage({ ...empty, walls: 1 }, 249).lost).toEqual({ walls: 0, houses: 0, shares: 0, energy: 0 });
  });
  it("familiegeld: politie bank, drugsdealer deels contant", () => {
    expect(splitFamilyMoney(101n, "POLICE")).toEqual({ cash: 0n, bank: 101n });
    expect(splitFamilyMoney(101n, "DEALER")).toEqual({ cash: 50n, bank: 51n });
  });
  it("loon en energie", () => {
    expect(wagePerMember(10, 100n, 3)).toBe(333n);
    expect(energyPerHour({ ...empty, shares: 9 })).toBe(4);
  });
});

it("oprichten: kosten, rang en unieke naam, ook gelijktijdig", async () => {
  const { ctx } = testCtx();
  const { playerId } = await newPlayer(ctx, "Arm");
  await expect(foundFamily(ctx, { playerId, name: "Kade", key: key() })).rejects.toThrow("minimaal Shoplifter");
  await db.player.update({ where: { id: playerId }, data: { rankPoints: 100 } });
  await expect(foundFamily(ctx, { playerId, name: "Kade", key: key() })).rejects.toThrow("niet genoeg contant");
  await expect(foundFamily(ctx, { playerId, name: "<b>", key: key() })).rejects.toThrow("Kies een naam");
  expect(await ok([founder(ctx, "Anna", "De Kade"), founder(ctx, "Bram", "de kade")])).toBe(1);
  expect(await db.family.count()).toBe(1);
});

describe("leden en rechten", () => {
  it("aannemen tot de huizen vol zijn", async () => {
    const { ctx } = testCtx();
    const owner = await founder(ctx, "Anna", "Kade");
    for (let i = 0; i < 4; i++) await member(ctx, `Lid${i}`, owner, "Kade");
    await expect(member(ctx, "Lid5", owner, "Kade")).rejects.toThrow("huizen zijn vol");
    expect((await family("Kade")).members).toHaveLength(5);
  });

  it("rollen: alleen omlaag, overdragen door de owner, leden zonder recht kunnen niets", async () => {
    const { ctx } = testCtx();
    const owner = await founder(ctx, "Anna", "Kade");
    const [b, c] = [await member(ctx, "Bram", owner, "Kade"), await member(ctx, "Cor", owner, "Kade")];
    await give(ctx, { familyId: (await family("Kade")).id }, 1_000_000n);
    const as = (playerId: string, id: string, what: Parameters<typeof manageMember>[1]["what"]) => manageMember(ctx, { playerId, id, what, key: key() });
    await expect(as(b, c, "LEADER")).rejects.toThrow("recht niet");
    await expect(build(ctx, { playerId: b, what: "walls", amount: "1", key: key() })).rejects.toThrow("recht niet");
    await expect(payMember(ctx, { playerId: b, name: "Bram", amount: "1", key: key() })).rejects.toThrow("recht niet");
    await as(owner, b, "LEADER");
    await expect(as(b, c, "OWNER")).rejects.toThrow("lagere rol");
    await expect(as(b, owner, "kick")).rejects.toThrow("lagere rol");
    await as(b, c, "MANAGER");
    await build(ctx, { playerId: c, what: "walls", amount: "2", key: key() });
    await expect(leaveFamily(ctx, { playerId: owner, key: key() })).rejects.toThrow("Draag");
    await as(owner, b, "OWNER");
    await leaveFamily(ctx, { playerId: owner, key: key() });
    expect(await family("Kade")).toMatchObject({ walls: 7 });
    expect((await family("Kade")).members.find((m) => m.playerId === b)!.role).toBe("OWNER");
  });
});

describe("geld", () => {
  it("storten, gelijktijdig uitbetalen en bouwen gaat nooit onder nul", async () => {
    const { ctx } = testCtx();
    const owner = await founder(ctx, "Anna", "Kade");
    await give(ctx, { playerId: owner, kind: "BANK" }, 100_000n);
    await depositToFamily(ctx, { playerId: owner, name: "kade", amount: "100000", key: key() });
    const jobs = Array.from({ length: 12 }, (_, i) =>
      i % 2 ? build(ctx, { playerId: owner, what: "walls", amount: "1", key: key() }) : payMember(ctx, { playerId: owner, name: "Anna", amount: "25000", key: key() }),
    );
    expect(await ok(jobs)).toBe(4);
    expect((await family("Kade")).account!.balance).toBe(0n);
  });

  it("uurloon via aandelen, per type verdeeld, en niets zonder energie", async () => {
    const { ctx, forward } = testCtx();
    const owner = await founder(ctx, "Anna", "Kade"); // politie: alles naar de bank
    const b = await member(ctx, "Bram", owner, "Kade");
    await db.player.update({ where: { id: b }, data: { type: "DEALER" } });
    const { id } = await family("Kade");
    await db.family.update({ where: { id }, data: { shares: 10, coffeeshops: 2, energy: 9 } });
    await setWage(ctx, { playerId: owner, amount: "100", key: key() });
    forward(120);
    await runDueJobs(ctx);
    // 2 coffeeshops x $1.500 erin, 10 aandelen x $100 eruit; energie 2 + 13/5 = 4
    expect(await family("Kade")).toMatchObject({ energy: 5 });
    expect((await family("Kade")).account!.balance).toBe(2_000n);
    expect((await balances(owner)).bank).toBe(500n);
    expect(await balances(b)).toEqual({ cash: 750n, bank: 250n });
    forward(3 * 3_600);
    await runDueJobs(ctx); // nog energie voor één uur, daarna stilstand
    expect((await family("Kade")).energy).toBe(1);
    expect((await family("Kade")).account!.balance).toBe(4_000n);
    expect((await family("Kade")).lastHour).toContain("Te weinig energie");
  });
});

it("crusher: maximum per uur, ook gelijktijdig", async () => {
  const { ctx, forward } = testCtx();
  const owner = await founder(ctx, "Anna", "Kade");
  await db.car.createMany({ data: Array.from({ length: 15 }, () => ({ playerId: owner, modelId: "duin", damage: 50, country: "Spanje", createdAt: ctx.now() })) });
  const crush = async () => {
    const cars = await db.car.findMany({ where: { playerId: owner } });
    return ok(cars.map((c) => crushCar(ctx, { playerId: owner, carId: c.id, key: key() })));
  };
  expect(await crush()).toBe(0);
  await db.family.updateMany({ data: { crusher: 1 } });
  expect(await crush()).toBe(10);
  forward(3_600);
  expect(await crush()).toBe(5);
  expect((await db.player.findUniqueOrThrow({ where: { id: owner } })).bullets).toBe(15 * 10); // $300 waarde / 30
});

describe("oorlog", () => {
  it("beschermt nieuwe families, sloopt in volgorde en laat een familie één keer vallen", async () => {
    const { ctx, forward } = testCtx();
    const a = await founder(ctx, "Anna", "Kade");
    const d = await founder(ctx, "Dirk", "Sluis");
    const helper = await member(ctx, "Bram", a, "Kade");
    await manageMember(ctx, { playerId: a, id: helper, what: "MANAGER", key: key() });
    await give(ctx, { familyId: (await family("Sluis")).id }, 100_001n);
    await db.player.updateMany({ data: { bullets: 10_000 } });
    const hit = (playerId: string, bullets: string) => attackFamily(ctx, { playerId, name: "Sluis", bullets, key: key() });
    await expect(hit(a, "1000")).rejects.toThrow("nog beschermd");
    await db.family.updateMany({ where: { name: "Sluis" }, data: { newUntil: null } });
    expect((await hit(a, "500")).message).toContain("2 muren");
    await expect(hit(a, "500")).rejects.toThrow("Wacht nog 1:00:00");
    forward(3_600);
    expect(await ok([hit(a, "9000"), hit(helper, "9000")])).toBe(1);
    const fallen = await db.family.findFirstOrThrow({ where: { name: "Sluis" }, include: { members: true, account: true } });
    expect(fallen).toMatchObject({ nameKey: null, members: [], account: { balance: 0n } });
    expect((await family("Kade")).account!.balance).toBe(50_000n);
    await expect(leaveFamily(ctx, { playerId: d, key: key() })).rejects.toThrow("niet in een familie");
  });

  it("opheffen kan alleen leeg", async () => {
    const { ctx } = testCtx();
    const a = await founder(ctx, "Anna", "Kade");
    await give(ctx, { familyId: (await family("Kade")).id }, 10n);
    await expect(disbandFamily(ctx, { playerId: a, key: key() })).rejects.toThrow("geld");
    await payMember(ctx, { playerId: a, name: "Anna", amount: "10", key: key() });
    await disbandFamily(ctx, { playerId: a, key: key() });
    expect(await db.familyMember.count()).toBe(0);
  });
});

it("forum is alleen voor de eigen familie", async () => {
  const { ctx } = testCtx();
  const a = await founder(ctx, "Anna", "Kade");
  const d = await founder(ctx, "Dirk", "Sluis");
  await postOnForum(ctx, { playerId: a, topicId: "", title: "Plan", body: "Vanavond", key: key() });
  const topic = await db.familyPost.findFirstOrThrow();
  await postOnForum(ctx, { playerId: a, topicId: topic.id, title: "", body: "Goed", key: key() });
  await expect(postOnForum(ctx, { playerId: d, topicId: topic.id, title: "", body: "Spion", key: key() })).rejects.toThrow("bestaat niet meer");
  expect(await db.familyPost.count()).toBe(2);
});

it("bots hebben families en nemen een echte speler aan", async () => {
  const { ctx } = testCtx("lose");
  await runBots(ctx);
  expect(await db.family.count({ where: { isBot: true } })).toBe(BOTS.families.length);
  expect(await db.familyMember.count()).toBe(BOTS.families.length * BOTS.perFamily);
  const { playerId } = await newPlayer(ctx, "Mens");
  await applyToFamily(ctx, { playerId, name: "De Kadebroeders", key: key() });
  await runBots(ctx);
  expect(await db.family.count()).toBe(BOTS.families.length);
  expect((await db.familyMember.findUniqueOrThrow({ where: { playerId } })).role).toBe("MEMBER");
});
