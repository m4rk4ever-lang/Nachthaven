import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { BOTS, COUNTRIES, CRIMES, DEFENSES, GOODS, KIDNAPS, TOOLS, WEAPONS } from "@/config/balance";
import { bulletsNeeded } from "@/game/combat";
import { roomFor } from "@/game/trade";
import { createPlayer } from "./account";
import { moveBetweenOwnAccounts, transferToPlayer } from "./bank";
import { placeBounty } from "./bounty";
import { attack, buyBullets, murder, practice, shootPolice } from "./combat";
import type { Ctx } from "./context";
import { commitCrime } from "./crime";
import { db } from "./db";
import { GameError } from "./errors";
import { buyItem, handleCar, stealCar } from "./cars";
import { ownedItems } from "./items";
import { helpPrisoner } from "./jail";
import { collectPimpIncome, currentPrices, pimp, smuggle, travel } from "./trade";
import { heal } from "./safety";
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

type Extra = (ctx: Ctx, playerId: string, country: string) => Promise<unknown>;
const key = () => randomUUID();

/** Naast een misdaad doet een bot één van deze dingen. */
const EXTRAS: Extra[] = [
  (ctx, playerId) => commitCrime(ctx, { playerId, crimeId: KIDNAPS[ctx.rng(KIDNAPS.length)]!.id, kind: "kidnap", key: key() }),
  async (ctx, playerId) => {
    const owned = await ownedItems(db, playerId);
    if (!TOOLS.some((t) => owned(t.id) > 0)) await buyItem(ctx, { playerId, itemId: TOOLS[0].id, key: key() });
    await stealCar(ctx, { playerId, key: key() });
  },
  async (ctx, playerId, country) => {
    const car = await db.car.findFirst({ where: { playerId, country } });
    if (car) await handleCar(ctx, { playerId, carId: car.id, what: "sell", key: key() });
  },
  async (ctx, playerId) => {
    await pimp(ctx, { playerId, key: key() });
    await collectPimpIncome(ctx, { playerId, key: key() });
  },
  async (ctx, playerId) => {
    const stay = await db.jailStay.findFirst({ where: { until: { gt: ctx.now() }, playerId: { not: playerId } }, orderBy: { until: "desc" } });
    if (stay) await helpPrisoner(ctx, { playerId, targetId: stay.playerId, how: "breakout", key: key() });
  },
  async (ctx, playerId) => {
    const cash = (await db.account.findFirstOrThrow({ where: { playerId, kind: "CASH" } })).balance;
    const best = [...WEAPONS, ...DEFENSES].filter((w) => w.price * 2n <= cash).sort((a, b) => b.power - a.power)[0];
    if (best) await buyItem(ctx, { playerId, itemId: best.id, key: key() });
    await polite(() => buyBullets(ctx, { playerId, amount: String(20 + ctx.rng(80)), key: key() }));
    await practice(ctx, { playerId, key: key() });
  },
  async (ctx, playerId) => {
    const bot = await db.player.findUniqueOrThrow({ where: { id: playerId } });
    if (bot.health < 60) await polite(() => heal(ctx, { playerId, key: key() }));
    await shootPolice(ctx, { playerId, key: key() });
  },
  /** Kan ook een echte speler zijn, volgens dezelfde regels. */
  async (ctx, playerId) => {
    const me = await db.player.findUniqueOrThrow({ where: { id: playerId } });
    const targets = await db.player.findMany({ where: { power: { lt: me.power } }, orderBy: { power: "desc" }, take: 20 });
    const target = targets[ctx.rng(Math.max(1, targets.length))];
    if (target) await attack(ctx, { playerId, targetName: target.name, key: key() });
  },
  /** Moord en premies alleen onder bots: echte spelers verliezen niets aan een computerspeler. */
  async (ctx, playerId) => {
    const me = await db.player.findUniqueOrThrow({ where: { id: playerId } });
    const rivals = await db.player.findMany({ where: { isBot: true, country: me.country, id: { not: playerId } } });
    const rival = rivals[ctx.rng(Math.max(1, rivals.length))];
    if (!rival) return;
    if (ctx.rng(BOTS.murderOneIn) === 0) await polite(() => placeBounty(ctx, { playerId, targetName: rival.name, amount: "10000", anonymous: ctx.rng(2) === 0, key: key() }));
    if (ctx.rng(BOTS.murderOneIn) === 0 && me.bullets >= bulletsNeeded(rival, me.murderBp)) {
      await murder(ctx, { playerId, targetName: rival.name, bullets: String(bulletsNeeded(rival, me.murderBp)), key: key() });
    }
  },
  /** Verkoopt alles, reist en koopt daar waar geld en ruimte voor is. */
  async (ctx, playerId) => {
    const owned = await ownedItems(db, playerId);
    for (const g of GOODS) if (owned(g.id) > 0) await smuggle(ctx, { playerId, goodId: g.id, amount: String(owned(g.id)), what: "sell", key: key() });
    const country = COUNTRIES[ctx.rng(COUNTRIES.length)]!;
    await travel(ctx, { playerId, country, key: key() });
    const good = GOODS[ctx.rng(GOODS.length)]!;
    const price = (await currentPrices(ctx))(country, good.id);
    const player = await db.player.findUniqueOrThrow({ where: { id: playerId }, include: { accounts: true } });
    const affordable = Number(player.accounts.find((a) => a.kind === "CASH")!.balance / price);
    const amount = Math.min(affordable, roomFor(good.kind, player.rankPoints, () => 0));
    if (amount > 0) await smuggle(ctx, { playerId, goodId: good.id, amount: String(amount), what: "buy", key: key() });
  },
];

/** Eén willekeurige extra handeling. Ook gebruikt door de simulatie. */
export async function extraActivity(ctx: Ctx, playerId: string): Promise<void> {
  const { country } = await db.player.findUniqueOrThrow({ where: { id: playerId } });
  await polite(() => EXTRAS[ctx.rng(EXTRAS.length)]!(ctx, playerId, country));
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
    await extraActivity(ctx, playerId);
  }
}
