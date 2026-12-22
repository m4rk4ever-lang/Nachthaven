import { randomUUID } from "node:crypto";
import { createPlayer } from "@/server/account";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { clearSystemAccountCache } from "@/server/ledger";

export const T0 = new Date("2026-01-05T12:00:00.000Z");

/** Verzetbare klok en vaste uitkomsten. rng 0 = altijd raak, max - 1 = altijd mis. */
export function testCtx(outcome: "win" | "lose" | "caught" = "win") {
  let time = T0.getTime();
  let calls = 0;
  const ctx: Ctx = {
    now: () => new Date(time),
    rng: (max) => {
      if (outcome === "win") return 0;
      if (outcome === "lose") return max - 1;
      return calls++ % 3 === 0 ? max - 1 : 0; // mislukt, wel gepakt, minimale straf
    },
  };
  return { ctx, forward: (seconds: number) => void (time += seconds * 1_000) };
}

export async function clearDatabase() {
  await db.$executeRawUnsafe(`TRUNCATE "User", "Player", "Lobby", "CasinoObject", "LotteryDraw", "GameLog", "Spot", "Land", "StockPrice", "Family", "Account", "LedgerTransaction", "LedgerEntry",
    "JobRun", "BulletFactory", "PoliceRound", "SmugglePrice", "EconomySnapshot", "RateLimit", "AuditLog" RESTART IDENTITY CASCADE`);
  clearSystemAccountCache();
}

export async function newPlayer(ctx: Ctx, name: string, options: { verified?: boolean; referrer?: string } = {}) {
  const ids = await createPlayer(ctx, {
    name,
    email: `${name.toLowerCase()}@example.test`,
    passwordHash: "-",
    type: "POLICE",
    referrer: options.referrer ?? "",
  });
  if (options.verified) await db.user.update({ where: { id: ids.userId }, data: { emailVerifiedAt: ctx.now() } });
  return ids;
}

export async function balances(playerId: string) {
  const rows = await db.account.findMany({ where: { playerId } });
  const of = (kind: string) => rows.find((r) => r.kind === kind)!.balance;
  return { cash: of("CASH"), bank: of("BANK") };
}

/** Elk saldo is de som van zijn boekingen, en alles samen is nul. */
export async function ledgerProblems() {
  return db.$queryRaw<unknown[]>`
    SELECT a."id" FROM "Account" a LEFT JOIN "LedgerEntry" e ON e."accountId" = a."id"
    WHERE a."kind" <> 'SYSTEM' GROUP BY a."id" HAVING a."balance" <> COALESCE(SUM(e."amount"), 0)
    UNION ALL SELECT NULL FROM "LedgerEntry" HAVING SUM("amount") <> 0`;
}

export const key = () => randomUUID();
