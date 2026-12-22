import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { BOTS, BUILDINGS, COUNTRIES, CRIMES, DEFENSES, FAMILY_WAR, GOODS, GUARDS, HOMES, KIDNAPS, PROTECTION, TOOLS, WEAPONS } from "@/config/balance";
import { bulletsNeeded, homeOf } from "@/game/combat";
import { may } from "@/game/family";
import { roomFor } from "@/game/trade";
import { createPlayer } from "./account";
import { moveBetweenOwnAccounts, transferToPlayer } from "./bank";
import { lockPlayers } from "./action";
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
import { buyHome, buyProtection, heal, hireGuard } from "./safety";
import { applyToFamily, attackFamily, build, createFamily, depositToFamily, handleApplication } from "./family";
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

/** Verdeelt de bots over hun families. Een gevallen familie begint opnieuw met dezelfde bots. */
async function ensureBotFamilies(ctx: Ctx): Promise<void> {
  const alive = await db.family.findMany({ where: { isBot: true, endedAt: null }, select: { name: true } });
  if (alive.length >= BOTS.families.length) return;
  for (const [i, name] of BOTS.families.entries()) {
    if (alive.some((f) => f.name === name)) continue;
    const crew = BOTS.names.slice(i * BOTS.perFamily, (i + 1) * BOTS.perFamily).map((n) => n.toLowerCase());
    await polite(() =>
      db.$transaction(async (tx) => {
        const bots = await tx.player.findMany({ where: { nameKey: { in: crew }, isBot: true, membership: null } });
        const [owner, ...rest] = bots;
        if (!owner || (await tx.family.findUnique({ where: { nameKey: name.toLowerCase() } }))) return;
        await lockPlayers(tx, bots.map((b) => b.id));
        const now = ctx.now();
        const family = await createFamily(tx, now, owner.id, name, true);
        await tx.family.update({
          where: { id: family.id },
          data: { houses: 3, walls: 20, shares: 5, coffeeshops: 1, wagePerShare: 200n, bio: "Een familie van computerspelers. Aanmelden mag altijd." },
        });
        await tx.familyMember.createMany({
          data: rest.map((b, n) => ({ playerId: b.id, familyId: family.id, joinedAt: now, role: n === 0 ? ("LEADER" as const) : n < 3 ? ("MANAGER" as const) : ("MEMBER" as const) })),
        });
      }),
    );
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
  /** Beschermt zichzelf zoals een speler dat zou doen. */
  async (ctx, playerId) => {
    const bot = await db.player.findUniqueOrThrow({ where: { id: playerId }, include: { accounts: true } });
    const cash = bot.accounts.find((a) => a.kind === "CASH")!.balance;
    const home = HOMES.findLast((h) => h.price * 2n <= cash && h.factorBp > homeOf(bot.home).factorBp);
    if (home) await buyHome(ctx, { playerId, homeId: home.id, key: key() });
    else if (cash >= GUARDS.price * 4n && bot.guards < GUARDS.max) await hireGuard(ctx, { playerId, key: key() });
    else if (cash >= PROTECTION.price * 4n) await buyProtection(ctx, { playerId, key: key() });
  },
  /** Kan ook een echte speler zijn, volgens dezelfde regels. */
  async (ctx, playerId) => {
    const me = await db.player.findUniqueOrThrow({ where: { id: playerId } });
    const targets = await db.player.findMany({ where: { power: { lt: me.power } }, orderBy: { power: "desc" }, take: 20 });
    const target = targets[ctx.rng(Math.max(1, targets.length))];
    if (target) await attack(ctx, { playerId, targetName: target.name, key: key() });
  },
  /** Moord en premies, op iedereen in hetzelfde land. Bots schieten ook als ze net te weinig kogels hebben. */
  async (ctx, playerId) => {
    const me = await db.player.findUniqueOrThrow({ where: { id: playerId } });
    const rivals = await db.player.findMany({ where: { country: me.country, id: { not: playerId } }, take: 500 });
    const rival = rivals[ctx.rng(Math.max(1, rivals.length))];
    if (!rival) return;
    if (ctx.rng(BOTS.murderOneIn) === 0) await polite(() => placeBounty(ctx, { playerId, targetName: rival.name, amount: "10000", anonymous: ctx.rng(2) === 0, key: key() }));
    if (ctx.rng(BOTS.murderOneIn) !== 0) return;
    const needed = bulletsNeeded(rival, me);
    if (me.bullets * 2 >= needed) await murder(ctx, { playerId, targetName: rival.name, bullets: String(Math.min(me.bullets, needed)), key: key() });
  },
  /** Stort, bouwt, houdt de energie op peil en valt soms een andere botfamilie aan. */
  async (ctx, playerId) => {
    const member = await db.familyMember.findUnique({ where: { playerId }, include: { family: { include: { account: true } } } });
    if (!member) {
      const open = await db.family.findMany({ where: { isBot: false, endedAt: null }, take: 50 });
      const choice = open[ctx.rng(Math.max(1, open.length))];
      if (choice) await applyToFamily(ctx, { playerId, name: choice.name, key: key() });
      return;
    }
    const { family, role } = member;
    const bank = (await db.account.findFirstOrThrow({ where: { playerId, kind: "BANK" } })).balance;
    if (bank > 1_000n) await depositToFamily(ctx, { playerId, name: family.name, amount: String(bank / 5n), key: key() });
    if (!may(role, "build")) return;
    if (family.energy < 100) await polite(() => build(ctx, { playerId, what: "energy", amount: "100", key: key() }));
    const wish = (["walls", "shares", "coffeeshops", "labs", "houses", "crusher"] as const)[ctx.rng(6)]!;
    if (family.account!.balance > BUILDINGS[wish].price * 2n) await polite(() => build(ctx, { playerId, what: wish, amount: "1", key: key() }));
    const me = await db.player.findUniqueOrThrow({ where: { id: playerId } });
    if (ctx.rng(BOTS.murderOneIn) !== 0 || me.bullets < FAMILY_WAR.minBullets) return;
    const rivals = await db.family.findMany({ where: { endedAt: null, id: { not: family.id } } });
    const rival = rivals[ctx.rng(Math.max(1, rivals.length))];
    if (rival) await attackFamily(ctx, { playerId, name: rival.name, bullets: String(me.bullets), key: key() });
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
  await ensureBotFamilies(ctx);
  // Bots nemen iedereen aan die zich meldt, zolang er plek is.
  const waiting = await db.familyApplication.findMany({ where: { family: { isBot: true } }, include: { family: { include: { members: { where: { role: "OWNER" } } } } }, take: 20 });
  for (const w of waiting) {
    const owner = w.family.members[0];
    if (owner) await polite(() => handleApplication(ctx, { playerId: owner.playerId, id: w.playerId, accept: true, key: randomUUID() }));
  }
  await db.friendship.updateMany({ where: { status: "PENDING", addressee: { isBot: true } }, data: { status: "ACCEPTED" } });

  // Wie in een lobby zit, wacht rustig tot het begint.
  const bots = await db.player.findMany({ where: { isBot: true, lobby: null }, include: { accounts: true } });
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
