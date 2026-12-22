import { db, type Tx } from "./db";
import { GameError } from "./errors";

/** Bronnen maken geld, putten laten geld verdwijnen. Elke fase voegt er toe. */
export const SYSTEM_ACCOUNTS = ["BRON_START", "BRON_MISDAAD", "BRON_REFERRAL",
  "BRON_GIJZELING", "BRON_AUTOHANDEL", "BRON_SMOKKEL", "BRON_PIMPEN",
  "PUT_WINKEL", "PUT_AUTOHANDEL", "PUT_BORG", "PUT_SMOKKEL", "PUT_RAMEN",
  "PUT_ZIEKENHUIS", "PUT_WONING", "PUT_KOGELS", "PUT_BESCHERMING", "PUT_DETECTIVE", "PUT_DOOD", "BRON_POLITIE",
  // Premies staan hier in bewaring tot ze worden uitbetaald of afgekocht.
  "KLUIS_PREMIE", "PUT_PREMIE",
  "BRON_OWNER", "PUT_OWNER",
] as const;
export type SystemAccount = (typeof SYSTEM_ACCOUNTS)[number];

export type AccountRef = { playerId: string; kind: "CASH" | "BANK" } | { system: SystemAccount };

export interface Posting {
  account: AccountRef;
  /** Positief = erbij, negatief = eraf. */
  amount: bigint;
}

const systemIds = new Map<SystemAccount, string>();

/** Bewust buiten de lopende transactie: een rollback mag de cache niet ongeldig maken. */
async function systemAccountId(code: SystemAccount): Promise<string> {
  const cached = systemIds.get(code);
  if (cached) return cached;
  await db.$executeRaw`
    INSERT INTO "Account" ("id", "kind", "code", "balance")
    VALUES (gen_random_uuid(), 'SYSTEM', ${code}, 0) ON CONFLICT ("code") DO NOTHING`;
  const account = await db.account.findUniqueOrThrow({ where: { code } });
  systemIds.set(code, account.id);
  return account.id;
}

/** Alleen voor tests, na het legen van de database. */
export const clearSystemAccountCache = () => systemIds.clear();

/** Vooraf klaarzetten, zodat een transactie geen tweede verbinding nodig heeft. */
export async function prepareSystemAccounts(): Promise<void> {
  if (systemIds.size === SYSTEM_ACCOUNTS.length) return;
  for (const code of SYSTEM_ACCOUNTS) await systemAccountId(code);
}

/**
 * De enige plek waar saldo's veranderen.
 * Lockt de spelersrekeningen op vaste volgorde, controleert het saldo en legt alles vast.
 */
export async function post(
  tx: Tx,
  now: Date,
  reason: string,
  postings: Posting[],
  memo = "",
): Promise<void> {
  if (postings.reduce((sum, p) => sum + p.amount, 0n) !== 0n) {
    throw new Error(`Boeking ${reason} telt niet op tot nul`);
  }
  if (postings.some((p) => p.amount === 0n)) throw new Error(`Boeking ${reason} bevat een nulbedrag`);

  const playerIds = [...new Set(postings.flatMap((p) => ("playerId" in p.account ? [p.account.playerId] : [])))];
  const rows = await tx.$queryRaw<{ id: string; playerId: string; kind: string; balance: bigint }[]>`
    SELECT "id", "playerId", "kind"::text AS "kind", "balance" FROM "Account"
    WHERE "playerId" = ANY(${playerIds}::uuid[]) ORDER BY "id" FOR UPDATE`;

  const entries: { accountId: string; amount: bigint; balanceAfter: bigint | null }[] = [];
  const changed = new Map<string, bigint>();
  for (const { account, amount } of postings) {
    if ("system" in account) {
      const accountId = systemIds.get(account.system);
      if (!accountId) throw new Error("Roep eerst prepareSystemAccounts() aan");
      entries.push({ accountId, amount, balanceAfter: null });
      continue;
    }
    const row = rows.find((r) => r.playerId === account.playerId && r.kind === account.kind);
    if (!row) throw new Error("Rekening bestaat niet");
    const balance = row.balance + amount;
    if (balance < 0n) {
      throw new GameError(account.kind === "CASH" ? "Je hebt niet genoeg contant geld." : "Er staat niet genoeg op je bank.");
    }
    row.balance = balance;
    changed.set(row.id, balance);
    entries.push({ accountId: row.id, amount, balanceAfter: balance });
  }

  for (const [id, balance] of changed) await tx.account.update({ where: { id }, data: { balance } });
  const transaction = await tx.ledgerTransaction.create({ data: { reason, memo, createdAt: now } });
  await tx.ledgerEntry.createMany({ data: entries.map((e) => ({ ...e, transactionId: transaction.id })) });
}
