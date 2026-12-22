import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { REFERRAL } from "@/config/balance";
import { moveBetweenOwnAccounts } from "@/server/bank";
import { commitCrime } from "@/server/crime";
import { db } from "@/server/db";
import { runDueJobs } from "@/server/jobs";
import { limit } from "@/server/rate-limit";
import { acceptFriend, removeFriend, requestFriend } from "@/server/social";
import { balances, clearDatabase, key, ledgerProblems, newPlayer, testCtx } from "./helpers";

beforeEach(clearDatabase);
afterEach(async () => expect(await ledgerProblems()).toEqual([]));

describe("misdaad", () => {
  it("houdt de wachttijd van 90 seconden op de server aan", async () => {
    const { ctx, forward } = testCtx("win");
    const { playerId } = await newPlayer(ctx, "Anna");
    const crime = () => commitCrime(ctx, { playerId, crimeId: "markt", key: key() });
    await crime();
    forward(89);
    await expect(crime()).rejects.toThrow("Wacht nog 0:01");
    forward(1);
    await expect(crime()).resolves.toMatchObject({ tone: "goed" });
  });

  it("verhoogt de rang", async () => {
    const { ctx, forward } = testCtx("win");
    const { playerId } = await newPlayer(ctx, "Anna");
    let last = "";
    for (let i = 0; i < 5; i++) {
      last = (await commitCrime(ctx, { playerId, crimeId: "markt", key: key() })).message;
      forward(90);
    }
    expect(last).toContain("Je bent nu Delivery Boy");
  });

  it("gevangenis blokkeert misdaad en bank tot de straf voorbij is", async () => {
    const { ctx, forward } = testCtx("caught");
    const { playerId } = await newPlayer(ctx, "Anna");
    await expect(commitCrime(ctx, { playerId, crimeId: "markt", key: key() })).resolves.toMatchObject({ tone: "slecht" });
    const deposit = () => moveBetweenOwnAccounts(ctx, "deposit", { playerId, amount: "1", key: key() });
    await expect(deposit()).rejects.toThrow("Je zit in de gevangenis, nog 1:00");
    forward(60);
    await expect(deposit()).resolves.toMatchObject({ tone: "goed" });
  });

  it("weigert een onbekende misdaad en een ongeldige sleutel", async () => {
    const { ctx } = testCtx();
    const { playerId } = await newPlayer(ctx, "Anna");
    await expect(commitCrime(ctx, { playerId, crimeId: "bank", key: key() })).rejects.toThrow("Kies een misdaad");
    await expect(commitCrime(ctx, { playerId, crimeId: "markt", key: "x" })).rejects.toThrow("Ongeldig verzoek");
  });
});

describe("periodieke taken", () => {
  it("haalt gemiste uren in en doet niets dubbel, ook met twee workers", async () => {
    const { ctx, forward } = testCtx();
    await newPlayer(ctx, "Anna");
    forward(120);
    await runDueJobs(ctx);
    expect(await db.economySnapshot.count()).toBe(1);
    forward(5 * 3600);
    await Promise.all([runDueJobs(ctx), runDueJobs(ctx)]);
    const snapshots = await db.economySnapshot.findMany({ orderBy: { roundAt: "asc" } });
    expect(snapshots).toHaveLength(6);
    expect(snapshots.at(-1)!.moneySupply).toBe(500n);
    expect(await runDueJobs(ctx)).toBe(0);
  });

  it("beloont een referral één keer, na verificatie en rang", async () => {
    const { ctx, forward } = testCtx();
    const a = await newPlayer(ctx, "Anna");
    const b = await newPlayer(ctx, "Bram", { referrer: "anna" });
    const run = async () => {
      forward(600);
      await runDueJobs(ctx);
      return (await balances(a.playerId)).bank;
    };
    await db.player.update({ where: { id: b.playerId }, data: { rankPoints: 40 } });
    expect(await run()).toBe(0n);
    await db.user.update({ where: { id: b.userId }, data: { emailVerifiedAt: ctx.now() } });
    expect(await run()).toBe(REFERRAL.reward);
    expect(await run()).toBe(REFERRAL.reward);
  });
});

it("vrienden: verzoek, accepteren, alleen de ontvanger beslist", async () => {
  const { ctx } = testCtx();
  const a = await newPlayer(ctx, "Anna");
  const b = await newPlayer(ctx, "Bram");
  await requestFriend(ctx, a.playerId, "bram");
  await expect(requestFriend(ctx, a.playerId, "Bram")).rejects.toThrow("staat al open");
  const { id } = await db.friendship.findFirstOrThrow();
  await expect(acceptFriend(a.playerId, id)).rejects.toThrow();
  await acceptFriend(b.playerId, id);
  await expect(requestFriend(ctx, b.playerId, "Anna")).rejects.toThrow("al je vriend");
  await removeFriend(a.playerId, id);
  expect(await db.friendship.count()).toBe(0);
});

it("rate limiting telt ook gelijktijdige verzoeken en loopt af", async () => {
  const { ctx, forward } = testCtx();
  const results = await Promise.allSettled(Array.from({ length: 15 }, () => limit(ctx, "loginPerAddress", "x")));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
  forward(15 * 60);
  await expect(limit(ctx, "loginPerAddress", "x")).resolves.toBeUndefined();
});
