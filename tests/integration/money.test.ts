import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { moveBetweenOwnAccounts, transferToPlayer } from "@/server/bank";
import { commitCrime } from "@/server/crime";
import { db } from "@/server/db";
import { post } from "@/server/ledger";
import { balances, clearDatabase, key, ledgerProblems, newPlayer, testCtx } from "./helpers";

const settle = async (jobs: Promise<unknown>[]) => {
  const results = await Promise.allSettled(jobs);
  return { ok: results.filter((r) => r.status === "fulfilled").length, results };
};

beforeEach(clearDatabase);
afterEach(async () => expect(await ledgerProblems()).toEqual([]));

describe("bank", () => {
  it("stort en neemt op", async () => {
    const { ctx } = testCtx();
    const { playerId } = await newPlayer(ctx, "Anna");
    expect(await balances(playerId)).toEqual({ cash: 500n, bank: 0n });
    await moveBetweenOwnAccounts(ctx, "deposit", { playerId, amount: "300", key: key() });
    await moveBetweenOwnAccounts(ctx, "withdraw", { playerId, amount: "100", key: key() });
    expect(await balances(playerId)).toEqual({ cash: 300n, bank: 200n });
  });

  it("weigert meer dan het saldo en laat niets achter", async () => {
    const { ctx } = testCtx();
    const { playerId } = await newPlayer(ctx, "Anna");
    await expect(moveBetweenOwnAccounts(ctx, "deposit", { playerId, amount: "501", key: key() })).rejects.toThrow("niet genoeg contant");
    expect(await balances(playerId)).toEqual({ cash: 500n, bank: 0n });
    expect(await db.actionRequest.count()).toBe(0);
  });

  it("maakt alleen over na e-mailverificatie", async () => {
    const { ctx } = testCtx();
    const a = await newPlayer(ctx, "Anna");
    await newPlayer(ctx, "Bram");
    await moveBetweenOwnAccounts(ctx, "deposit", { playerId: a.playerId, amount: "500", key: key() });
    const send = () => transferToPlayer(ctx, { playerId: a.playerId, amount: "50", recipient: "bram", key: key() });
    await expect(send()).rejects.toThrow("Bevestig eerst");
    await db.user.update({ where: { id: a.userId }, data: { emailVerifiedAt: ctx.now() } });
    await expect(send()).resolves.toMatchObject({ tone: "goed" });
  });
});

describe("gelijktijdige verzoeken", () => {
  it("50 stortingen van $100 bij $500: precies 5 lukken", async () => {
    const { ctx } = testCtx();
    const { playerId } = await newPlayer(ctx, "Anna");
    const { ok } = await settle(
      Array.from({ length: 50 }, () => moveBetweenOwnAccounts(ctx, "deposit", { playerId, amount: "100", key: key() })),
    );
    expect(ok).toBe(5);
    expect(await balances(playerId)).toEqual({ cash: 0n, bank: 500n });
  });

  it("dubbelklik: 20 keer dezelfde sleutel boekt één keer", async () => {
    const { ctx } = testCtx();
    const { playerId } = await newPlayer(ctx, "Anna");
    const same = key();
    const { ok } = await settle(
      Array.from({ length: 20 }, () => moveBetweenOwnAccounts(ctx, "deposit", { playerId, amount: "100", key: same })),
    );
    expect(ok).toBe(20); // iedereen krijgt hetzelfde antwoord
    expect(await balances(playerId)).toEqual({ cash: 400n, bank: 100n });
  });

  it("20 misdaden tegelijk: één telt, de rest moet wachten", async () => {
    const { ctx } = testCtx("win");
    const { playerId } = await newPlayer(ctx, "Anna");
    const { ok } = await settle(Array.from({ length: 20 }, () => commitCrime(ctx, { playerId, crimeId: "markt", key: key() })));
    expect(ok).toBe(1);
    expect(await db.crimeAttempt.count()).toBe(1);
    expect((await balances(playerId)).cash).toBe(540n);
  });

  it("kruislings overmaken geeft geen deadlock en geen geldverlies", async () => {
    const { ctx } = testCtx();
    const players = await Promise.all(["Anna", "Bram", "Cor"].map((n) => newPlayer(ctx, n, { verified: true })));
    for (const p of players) await moveBetweenOwnAccounts(ctx, "deposit", { playerId: p.playerId, amount: "500", key: key() });
    const names = ["Anna", "Bram", "Cor"];
    const { results } = await settle(
      Array.from({ length: 120 }, (_, i) =>
        transferToPlayer(ctx, {
          playerId: players[i % 3]!.playerId,
          recipient: names[(i + 1 + (i % 2)) % 3]!,
          amount: String(50 + i),
          key: key(),
        }),
      ),
    );
    for (const r of results) if (r.status === "rejected") expect(String(r.reason)).toContain("niet genoeg op je bank");
    const all = await Promise.all(players.map((p) => balances(p.playerId)));
    expect(all.reduce((sum, b) => sum + b.bank + b.cash, 0n)).toBe(1_500n);
    expect(all.every((b) => b.bank >= 0n)).toBe(true);
  });
});

describe("database als laatste verdediging", () => {
  it("weigert een negatief saldo, een scheve boeking en wijzigen van het grootboek", async () => {
    const { ctx } = testCtx();
    const { playerId } = await newPlayer(ctx, "Anna");
    await expect(db.account.updateMany({ where: { playerId }, data: { balance: -1n } })).rejects.toThrow();
    await expect(db.ledgerEntry.deleteMany()).rejects.toThrow();
    await expect(db.ledgerTransaction.updateMany({ data: { reason: "X" } })).rejects.toThrow();
    const account = await db.account.findFirstOrThrow({ where: { playerId } });
    await expect(
      db.ledgerTransaction.create({
        data: { reason: "SCHEEF", createdAt: ctx.now(), entries: { create: { accountId: account.id, amount: 5n } } },
      }),
    ).rejects.toThrow();
    await expect(
      db.$transaction((tx) => post(tx, ctx.now(), "SCHEEF", [{ account: { playerId, kind: "CASH" }, amount: 5n }])),
    ).rejects.toThrow("telt niet op");
  });
});
