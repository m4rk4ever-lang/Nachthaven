/**
 * Simuleert spelers met een virtuele klok, via dezelfde servercode en database als het echte spel.
 *
 *   SIM_DATABASE_URL=... npm run simulate -- --players 1000 --days 30
 *
 * De database wordt eerst leeggemaakt en moet daarom op _sim eindigen.
 */
import "dotenv/config";
import { randomInt, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { rebuildDatabase } from "../../scripts/rebuild-database";
import { CRIMES, RANKS, REFERRAL, START } from "@/config/balance";
import { crimeChanceBp } from "@/game/crime";
import { formatMoney, formatNumber } from "@/game/format";
import { secureRng } from "@/game/random";
import { rankIndex } from "@/game/ranks";
import { createPlayer } from "@/server/account";
import { moveBetweenOwnAccounts, transferToPlayer } from "@/server/bank";
import { extraActivity } from "@/server/bots";
import type { Ctx } from "@/server/context";
import { commitCrime } from "@/server/crime";
import { db } from "@/server/db";
import { GameError } from "@/server/errors";
import { runDueJobs } from "@/server/jobs";

const { values } = parseArgs({
  options: { players: { type: "string", default: "1000" }, days: { type: "string", default: "30" } },
});
const PLAYERS = Number(values.players);
const DAYS = Number(values.days);
const url = process.env.SIM_DATABASE_URL ?? "postgresql://nachthaven:nachthaven@localhost:5432/nachthaven_sim";
process.env.DATABASE_URL = url;

const DAY = 86_400_000;
const T0 = Date.parse("2026-01-01T00:00:00Z");
/** Beurten per dag: af en toe, dagelijks en fanatiek. Een beurt is een misdaad en vaak nog iets anders. */
const HABITS = [
  { share: 60, crimes: 3 },
  { share: 30, crimes: 9 },
  { share: 10, crimes: 30 },
];

interface Sim {
  playerId: string;
  name: string;
  crimesPerDay: number;
  time: number;
  exp: Map<string, { attempts: number; successes: number }>;
}

let actions = 0;
let refused = 0;
/** Voert een actie uit. Een nette weigering mag, elke andere fout stopt de simulatie. */
async function attempt<T>(work: Promise<T>): Promise<T | null> {
  actions++;
  try {
    return await work;
  } catch (error) {
    if (!(error instanceof GameError)) throw error;
    refused++;
    return null;
  }
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) await work(items[next++]!);
    }),
  );
}

function pickCrime(sim: Sim): string {
  if (randomInt(10) === 0) return CRIMES[randomInt(CRIMES.length)]!.id;
  const value = (c: (typeof CRIMES)[number]) =>
    crimeChanceBp(c, sim.exp.get(c.id) ?? { attempts: 0, successes: 0 }) * Number(c.reward.min + c.reward.max);
  return [...CRIMES].sort((a, b) => value(b) - value(a))[0]!.id;
}

async function playDay(sim: Sim, all: Sim[], dayStart: number) {
  const { playerId } = sim;
  // Minimaal één seconde na middernacht: het vorige uur is dan al afgesloten door de worker.
  sim.time = Math.max(sim.time, dayStart) + (1 + randomInt(6 * 3600)) * 1_000;
  const ctx: Ctx = { now: () => new Date(sim.time), rng: secureRng };
  const crimes = randomInt(sim.crimesPerDay * 2 + 1);

  for (let i = 0; i < crimes; i++) {
    const crimeId = pickCrime(sim);
    const input = { playerId, crimeId, key: randomUUID() };
    // Eén op de 50 dubbelklikt.
    const clicks = randomInt(50) === 0 ? 2 : 1;
    const [result] = await Promise.all(Array.from({ length: clicks }, () => attempt(commitCrime(ctx, input))));
    if (result) {
      const exp = sim.exp.get(crimeId) ?? { attempts: 0, successes: 0 };
      exp.attempts++;
      if (result.tone === "goed") exp.successes++;
      sim.exp.set(crimeId, exp);
    }
    if (randomInt(3) > 0) {
      actions++;
      await extraActivity(ctx, playerId);
    }
    sim.time += (90 + randomInt(600)) * 1_000; // soms nog in de gevangenis: dan volgt een weigering
  }
  sim.time += 180_000;

  const cash = (await db.account.findFirstOrThrow({ where: { playerId, kind: "CASH" } })).balance;
  if (cash > 10n) {
    const amount = String((cash * BigInt(50 + randomInt(51))) / 100n);
    await attempt(moveBetweenOwnAccounts(ctx, "deposit", { playerId, amount, key: randomUUID() }));
  }
  if (randomInt(10) === 0) {
    const recipient = all[randomInt(all.length)]!.name;
    await attempt(transferToPlayer(ctx, { playerId, recipient, amount: String(1 + randomInt(5_000)), key: randomUUID() }));
  }
  if (randomInt(20) === 0) {
    // Twee tegelijk meer opnemen dan er samen op staat.
    const bank = (await db.account.findFirstOrThrow({ where: { playerId, kind: "BANK" } })).balance;
    const amount = String((bank * 6n) / 10n + 1n);
    await Promise.all(
      [1, 2].map(() => attempt(moveBetweenOwnAccounts(ctx, "withdraw", { playerId, amount, key: randomUUID() }))),
    );
  }
}

await rebuildDatabase(url);
const started = Date.now();
const sims: Sim[] = [];
const start: Ctx = { now: () => new Date(T0), rng: secureRng };
for (let i = 0; i < PLAYERS; i++) {
  const name = `sim${i}`;
  const roll = (i * 100) / PLAYERS;
  const habit = roll < 60 ? HABITS[0]! : roll < 90 ? HABITS[1]! : HABITS[2]!;
  const type = (["POLICE", "DEALER", "SCIENTIST"] as const)[i % 3]!;
  const referrer = i > 0 && i % 5 === 0 ? `sim${randomInt(i)}` : "";
  const { playerId } = await createPlayer(start, { name, email: `${name}@example.test`, passwordHash: "-", type, referrer });
  sims.push({ playerId, name, crimesPerDay: habit.crimes, time: T0, exp: new Map() });
}
await db.user.updateMany({ data: { emailVerifiedAt: new Date(T0) } });

for (let day = 0; day < DAYS; day++) {
  await pool(sims, 8, (sim) => playDay(sim, sims, T0 + day * DAY));
  const end = Math.max(T0 + (day + 1) * DAY, ...sims.map((s) => s.time)) + 120_000;
  await runDueJobs({ now: () => new Date(end), rng: secureRng });
  console.error(`dag ${day + 1}/${DAYS}, ${actions} acties, ${Math.round((Date.now() - started) / 1000)} s`);
}

// Twee uur later nog een ronde, zodat de laatste uurtelling alle acties bevat.
const closing = Math.max(...sims.map((s) => s.time), T0 + DAYS * DAY) + 7_200_000;
await runDueJobs({ now: () => new Date(closing), rng: secureRng });

const one = async <T>(query: Promise<T[]>) => (await query)[0]!;
const { supply, lowest } = await one(db.$queryRaw<{ supply: bigint; lowest: bigint }[]>`
  SELECT SUM("balance")::bigint AS supply, MIN("balance")::bigint AS lowest FROM "Account" WHERE "kind" <> 'SYSTEM'`);
const { lowestEver } = await one(db.$queryRaw<{ lowestEver: bigint }[]>`
  SELECT MIN("balanceAfter")::bigint AS "lowestEver" FROM "LedgerEntry"`);
const { drift } = await one(db.$queryRaw<{ drift: bigint }[]>`
  SELECT COUNT(*)::bigint AS drift FROM (
    SELECT a."id" FROM "Account" a LEFT JOIN "LedgerEntry" e ON e."accountId" = a."id" WHERE a."kind" <> 'SYSTEM'
    GROUP BY a."id" HAVING a."balance" <> COALESCE(SUM(e."amount"), 0)) d`);
const flows = await db.$queryRaw<{ code: string; amount: bigint }[]>`
  SELECT a."code", -SUM(e."amount")::bigint AS amount FROM "Account" a JOIN "LedgerEntry" e ON e."accountId" = a."id"
  WHERE a."kind" = 'SYSTEM' GROUP BY 1 ORDER BY 2 DESC`;
const flow = (code: string) => flows.find((f) => f.code === code)?.amount ?? 0n;
const unexplained = supply - flows.reduce((sum, f) => sum + f.amount, 0n);
// Onafhankelijk van het grootboek: de misdaadlog, het aantal spelers en de referrals.
const crime = await db.crimeAttempt.aggregate({ _sum: { reward: true }, _count: true });
const referrals = BigInt(await db.referral.count({ where: { rewardedAt: { not: null } } }));
const logsMatch =
  flow("BRON_MISDAAD") + flow("BRON_GIJZELING") === (crime._sum.reward ?? 0n) &&
  flow("BRON_START") === BigInt(PLAYERS) * START.cash &&
  flow("BRON_REFERRAL") === referrals * REFERRAL.reward;
const { overloaded } = (await db.$queryRaw<{ overloaded: bigint }[]>`SELECT COUNT(*)::bigint AS overloaded FROM "Item" WHERE "quantity" < 0`)[0]!;
const snapshot = await db.economySnapshot.findFirstOrThrow({ orderBy: { roundAt: "desc" } });
const players = await db.player.findMany({ select: { rankPoints: true } });
const ranks = RANKS.map((r, i) => [r.name, players.filter((p) => rankIndex(p.rankPoints) === i).length] as const);
const wealth = await db.$queryRaw<{ total: bigint }[]>`
  SELECT SUM("balance")::bigint AS total FROM "Account" WHERE "kind" <> 'SYSTEM' GROUP BY "playerId" ORDER BY total`;

const checks: [string, boolean][] = [
  ["Geen negatief saldo, nu en op elk moment", lowest >= 0n && lowestEver >= 0n],
  ["Elk saldo is gelijk aan de som van zijn boekingen", drift === 0n],
  ["Geen onverklaard geld", unexplained === 0n],
  ["Misdaadlog, startgeld en referrals kloppen met het grootboek", logsMatch],
  ["Geen negatieve voorraad", overloaded === 0n],
  ["Uurtelling klopt met de saldo's", snapshot.moneySupply === supply],
];
console.log(`# Simulatie: ${formatNumber(PLAYERS)} spelers, ${DAYS} dagen

- Acties: ${formatNumber(actions)}, waarvan netjes geweigerd: ${formatNumber(refused)}
- Misdaden, gijzelingen en autodiefstallen: ${formatNumber(crime._count)}
- Duur: ${Math.round((Date.now() - started) / 1000)} s

| Herkomst | Bedrag |
|---|---:|
${flows.map((f) => `| ${f.code} | ${formatMoney(f.amount)} |`).join("\n")}
| **In omloop** | **${formatMoney(supply)}** |
| Onverklaard | ${formatMoney(unexplained)} |

Vermogen per speler: mediaan ${formatMoney(wealth[Math.floor(wealth.length / 2)]!.total)}, hoogste ${formatMoney(wealth.at(-1)!.total)}.

| Rang | Spelers |
|---|---:|
${ranks.map(([name, count]) => `| ${name} | ${count} |`).join("\n")}

${checks.map(([name, ok]) => `- ${ok ? "OK" : "FOUT"}: ${name}`).join("\n")}`);
await db.$disconnect();
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
