import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { BOTS, CRIMES } from "@/config/balance";
import { createPlayer } from "./account";
import { moveBetweenOwnAccounts, transferToPlayer } from "./bank";
import type { Ctx } from "./context";
import { commitCrime } from "./crime";
import { db } from "./db";
import { GameError } from "./errors";
import { newToken } from "./tokens";

const TYPES = ["POLICE", "DEALER", "SCIENTIST"] as const;

/** Maakt ontbrekende bots aan. Inloggen kan niet: het wachtwoord is willekeurig en onbekend. */
async function ensureBots(ctx: Ctx): Promise<void> {
  const keys = BOTS.names.map((n) => n.toLowerCase());
  const existing = new Set((await db.player.findMany({ where: { nameKey: { in: keys } } })).map((p) => p.nameKey));
  const missing = BOTS.names.filter((n) => !existing.has(n.toLowerCase()));
  if (missing.length === 0) return;
  const passwordHash = await hash(newToken());
  for (const name of missing) {
    const email = `${name.toLowerCase()}@bots.invalid`;
    await polite(async () => {
      const { userId } = await createPlayer(ctx, {
        name, email, passwordHash, type: TYPES[ctx.rng(TYPES.length)]!, referrer: "", isBot: true,
      });
      await db.user.update({ where: { id: userId }, data: { emailVerifiedAt: ctx.now() } });
    });
  }
}

/** Een weigering (wachttijd, gevangenis, te weinig geld) hoort bij het spel. */
async function polite(work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof GameError)) throw error;
  }
}

/** Eén ronde. Bots gebruiken dezelfde acties, wachttijden en kansen als spelers. */
export async function runBots(ctx: Ctx): Promise<void> {
  await ensureBots(ctx);
  await db.friendship.updateMany({ where: { status: "PENDING", addressee: { isBot: true } }, data: { status: "ACCEPTED" } });

  const bots = await db.player.findMany({ where: { isBot: true }, include: { accounts: true } });
  for (const bot of bots) {
    if (ctx.rng(BOTS.oneIn) !== 0) continue;
    const playerId = bot.id;
    if (ctx.rng(BOTS.depositOneIn) === 0) {
      const cash = bot.accounts.find((a) => a.kind === "CASH")!.balance;
      if (cash > 1n) await polite(() => moveBetweenOwnAccounts(ctx, "deposit", { playerId, amount: String(cash / 2n), key: randomUUID() }));
    }
    if (ctx.rng(BOTS.transferOneIn) === 0) {
      // Alleen onderling: bots geven geen geld aan echte spelers.
      const recipient = bots[ctx.rng(bots.length)]!.name;
      const amount = String(10 + ctx.rng(200));
      await polite(() => transferToPlayer(ctx, { playerId, recipient, amount, key: randomUUID() }));
    }
    const crimeId = CRIMES[ctx.rng(CRIMES.length)]!.id;
    await polite(() => commitCrime(ctx, { playerId, crimeId, key: randomUUID() }));
  }
}
