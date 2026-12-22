import { COUNTRIES, FACTORY, JOBS, RANKS, REFERRAL, SECURITY, SMUGGLE } from "@/config/balance";
import { dueRounds } from "@/game/rounds";
import { lockPlayers } from "./action";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { lotteryDraw } from "./casino";
import { familyHour } from "./family";
import { exchangeRound, expireListings } from "./market";
import { expireLobbies } from "./lobby";
import { expireChallenges } from "./race";
import { post, prepareSystemAccounts } from "./ledger";

interface Job {
  name: keyof typeof JOBS;
  run: (tx: Tx, roundAt: Date, now: Date, ctx: Ctx) => Promise<void>;
}

/** Eén beloning per aangebrachte speler, zodra die geverifieerd is en de rang heeft. */
async function referralRewards(tx: Tx, _roundAt: Date, now: Date) {
  const due = await tx.referral.findMany({
    where: {
      rewardedAt: null,
      referred: {
        rankPoints: { gte: RANKS[REFERRAL.minRankIndex]!.points },
        user: { emailVerifiedAt: { not: null } },
      },
    },
    include: { referred: { select: { name: true } } },
    take: 500,
  });
  if (due.length === 0) return;
  await lockPlayers(tx, due.map((r) => r.referrerId));
  for (const referral of due) {
    await tx.referral.update({ where: { referredId: referral.referredId }, data: { rewardedAt: now } });
    await post(
      tx,
      now, // Nooit terugboeken in de tijd: dan mist de uurtelling het bedrag.
      "REFERRAL",
      [
        { account: { system: "BRON_REFERRAL" }, amount: -REFERRAL.reward },
        { account: { playerId: referral.referrerId, kind: "BANK" }, amount: REFERRAL.reward },
      ],
      referral.referred.name,
    );
  }
}

/** Telt per uur hoeveel geld is ontstaan en verdwenen. Bron voor het beheerdashboard in fase 7. */
async function economySnapshot(tx: Tx, roundAt: Date) {
  const previous = await tx.economySnapshot.findFirst({ where: { roundAt: { lt: roundAt } }, orderBy: { roundAt: "desc" } });
  const since = previous?.roundAt ?? new Date(0);
  const [totals] = await tx.$queryRaw<{ created: bigint; destroyed: bigint }[]>`
    SELECT
      COALESCE(-SUM(e."amount") FILTER (WHERE e."amount" < 0), 0)::bigint AS "created",
      COALESCE(SUM(e."amount") FILTER (WHERE e."amount" > 0), 0)::bigint AS "destroyed"
    FROM "LedgerTransaction" t
    JOIN "LedgerEntry" e ON e."transactionId" = t."id"
    JOIN "Account" a ON a."id" = e."accountId" AND a."kind" = 'SYSTEM'
    WHERE t."createdAt" > ${since} AND t."createdAt" <= ${roundAt}`;
  const { created, destroyed } = totals!;
  const moneySupply = (previous?.moneySupply ?? 0n) + created - destroyed;
  await tx.economySnapshot.create({ data: { roundAt, moneySupply, created, destroyed } });
}

/** Elk land krijgt per ronde nieuwe kogels, tot het magazijn vol is. */
async function bulletFactory(tx: Tx) {
  for (const country of [...COUNTRIES].sort()) {
    await tx.$executeRaw`
      INSERT INTO "BulletFactory" ("country", "stock") VALUES (${country}, ${FACTORY.perRound})
      ON CONFLICT ("country") DO UPDATE SET "stock" = LEAST(${FACTORY.maxStock}, "BulletFactory"."stock" + ${FACTORY.perRound})`;
  }
}

/** Bewaart niets langer dan nodig. */
async function cleanup(tx: Tx, roundAt: Date) {
  const dayAgo = new Date(roundAt.getTime() - 24 * 3_600_000);
  const keysBefore = new Date(roundAt.getTime() - SECURITY.actionKeyHours * 3_600_000);
  await tx.session.deleteMany({ where: { expiresAt: { lte: roundAt } } });
  await tx.emailToken.deleteMany({ where: { expiresAt: { lte: roundAt } } });
  await tx.actionRequest.deleteMany({ where: { createdAt: { lt: keysBefore } } });
  await tx.policeRound.deleteMany({ where: { roundAt: { lt: dayAgo } } });
  await tx.smugglePrice.deleteMany({ where: { hourAt: { lt: new Date(roundAt.getTime() - SMUGGLE.keepPriceHours * 3_600_000) } } });
  await tx.rateLimit.deleteMany({ where: { windowStart: { lt: dayAgo } } });
}

const ALL: Job[] = [
  { name: "referralRewards", run: referralRewards },
  { name: "economySnapshot", run: economySnapshot },
  { name: "families", run: familyHour },
  { name: "bulletFactory", run: bulletFactory },
  { name: "lottery", run: (tx, roundAt, now, ctx) => lotteryDraw(ctx.rng)(tx, roundAt, now) },
  {
    name: "staleGames",
    run: async (tx, _roundAt, now) => {
      await expireLobbies(tx, now);
      await expireListings(tx, now);
      await expireChallenges(tx, new Date(now.getTime() - 24 * 3_600_000), now);
    },
  },
  { name: "exchange", run: (tx, roundAt, now, ctx) => exchangeRound(ctx.rng)(tx, roundAt, now) },
  { name: "cleanup", run: cleanup },
];

/** Een minuut marge, zodat transacties die net voor de ronde begonnen klaar zijn. */
const SETTLE_MS = 60_000;

/**
 * Voert alle openstaande rondes uit, ook gemiste. Elke ronde is één transactie die begint
 * met het claimen van de ronde. Een tweede worker kan hem dus niet nog eens uitvoeren.
 */
export async function runDueJobs(ctx: Ctx): Promise<number> {
  await prepareSystemAccounts();
  const settled = new Date(ctx.now().getTime() - SETTLE_MS);
  let executed = 0;
  for (const job of ALL) {
    const last = await db.jobRun.findFirst({ where: { job: job.name }, orderBy: { roundAt: "desc" } });
    for (const roundAt of dueRounds(last?.roundAt ?? null, settled, JOBS[job.name])) {
      executed += await db.$transaction(
        async (tx) => {
          const now = ctx.now();
          const claimed = await tx.$executeRaw`
            INSERT INTO "JobRun" ("job", "roundAt", "ranAt") VALUES (${job.name}, ${roundAt}, ${now})
            ON CONFLICT DO NOTHING`;
          if (claimed) await job.run(tx, roundAt, now, ctx);
          return claimed;
        },
        { timeout: 60_000 },
      );
    }
  }
  return executed;
}
