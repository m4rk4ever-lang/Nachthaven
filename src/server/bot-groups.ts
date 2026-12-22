import { randomUUID } from "node:crypto";
import { ARM_CLASSES, CASINO, DUNGEON, HIGHWAY, LOBBIES, ORGANIZED, WEAPONS, type LobbyKindId, type LobbyRole } from "@/config/balance";
import type { Player } from "@/generated/prisma/client";
import { minimumFunds } from "@/game/group";
import { moveBetweenOwnAccounts } from "./bank";
import { buyCar, buyItem } from "./cars";
import { buyTickets, play } from "./casino";
import { buyBullets } from "./combat";
import type { Ctx } from "./context";
import { db } from "./db";
import { GameError } from "./errors";
import { ownedItems } from "./items";
import { freeRoles, getReady, joinLobby, leaveLobby, openLobby, startLobby } from "./lobby";
import { travel } from "./trade";
import { accept, challenge } from "./race";

const key = () => randomUUID();
async function tried(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    if (error instanceof GameError) return false;
    throw error;
  }
}
const pick = <T>(ctx: Ctx, list: T[]): T | undefined => (list.length > 0 ? list[ctx.rng(list.length)] : undefined);

/** Zorgt dat een bot genoeg contant geld heeft, als hij het op de bank heeft staan. */
async function withCash(ctx: Ctx, playerId: string, need: bigint): Promise<boolean> {
  const accounts = await db.account.findMany({ where: { playerId } });
  const cash = accounts.find((a) => a.kind === "CASH")!.balance;
  const bank = accounts.find((a) => a.kind === "BANK")!.balance;
  if (cash >= need) return true;
  return cash + bank >= need && tried(() => moveBetweenOwnAccounts(ctx, "withdraw", { playerId, amount: String(need - cash), key: key() }));
}

/** Een bot die vrij is en het kan betalen. Is er in dit land niemand, dan reist er een heen. */
async function recruit(ctx: Ctx, kind: LobbyKindId, role: LobbyRole, stake: bigint, country: string): Promise<Player | undefined> {
  const need = minimumFunds(kind, role, stake);
  const rich = (list: Awaited<ReturnType<typeof available>>) => list.filter((p) => p.accounts.reduce((n, a) => n + a.balance, 0n) >= need);
  const local = pick(ctx, rich(await available(ctx, kind, country)));
  if (local) return local;
  const visitor = pick(ctx, rich(await available(ctx, kind)));
  if (!visitor || !(await tried(() => travel(ctx, { playerId: visitor.id, country, key: key() })))) return undefined;
  return { ...visitor, country };
}
const available = (ctx: Ctx, kind: LobbyKindId, country?: string) => {
  const now = ctx.now();
  const { cooldown } = LOBBIES[kind];
  return db.player.findMany({
    where: {
      isBot: true, ...(country ? { country } : {}), lobby: null,
      OR: [{ hiddenUntil: null }, { hiddenUntil: { lt: now } }],
      jailStays: { none: { until: { gt: now } } },
      ...(cooldown ? { cooldowns: { none: { action: cooldown, readyAt: { gt: now } } } } : {}),
    },
    include: { accounts: true },
    orderBy: { rankPoints: "desc" },
    take: 100,
  });
};

/** Koopt wat de rol nodig heeft en meldt de bot gereed. */
async function prepare(ctx: Ctx, bot: Player, kind: LobbyKindId, role: LobbyRole, stake: bigint): Promise<boolean> {
  const playerId = bot.id;
  const choice: Record<string, string> = {};
  let cost = stake;
  const needBullets = async (n: number) => {
    choice.bullets = String(n);
    const { bullets } = await db.player.findUniqueOrThrow({ where: { id: playerId } });
    return bullets >= n || ((await withCash(ctx, playerId, BigInt(n) * 25n)) && tried(() => buyBullets(ctx, { playerId, amount: String(n), key: key() })));
  };
  if (role === "DRIVER" || kind === "CIRCUIT") {
    const taken = (await db.challenge.findMany({ where: { creatorId: playerId, carId: { not: null } } })).map((c) => c.carId!);
    const find = () => db.car.findFirst({ where: { playerId, country: bot.country, id: { notIn: taken } }, orderBy: { damage: "asc" } });
    let car = await find();
    if (!car && (await withCash(ctx, playerId, 1_500n)) && (await tried(() => buyCar(ctx, { playerId, modelId: "kievit", key: key() })))) car = await find();
    if (!car) return false;
    choice.carId = car.id;
  }
  if (kind === "ORGANIZED") {
    if (role === "LEADER") cost += ORGANIZED.leaderCost;
    if (role === "WEAPONS") {
      choice.rifles = "1";
      cost += ORGANIZED.rifle.price;
      if (!(await needBullets(50))) return false;
    }
    if (role === "CODE") {
      choice.tool = "watch";
      cost += ORGANIZED.tools.watch.price;
    }
  }
  if (kind === "HIGHWAY" && role === "LEADER") {
    cost += HIGHWAY.weaponPrice;
    if (!(await needBullets(40))) return false;
  }
  if (kind === "DUNGEON") {
    const owned = await ownedItems(db, playerId);
    if (!WEAPONS.some((w) => owned(w.id) > 0) && !((await withCash(ctx, playerId, WEAPONS[0].price)) && (await tried(() => buyItem(ctx, { playerId, itemId: WEAPONS[0].id, key: key() }))))) return false;
    if (!(await needBullets(DUNGEON.bullets.min))) return false;
  }
  return (await withCash(ctx, playerId, cost)) && tried(() => getReady(ctx, { playerId, choice, key: key() }));
}

/** Vult per ronde één plek in elke open lobby, en start lobby's van bots die vol zijn. */
async function fillLobbies(ctx: Ctx) {
  const lobbies = await db.lobby.findMany({ where: { doneAt: null, inviteOnly: false }, include: { members: { include: { player: true } } }, orderBy: { createdAt: "asc" }, take: 40 });
  for (const lobby of lobbies) {
    const leader = lobby.members.find((m) => m.role === "LEADER");
    if (!leader) continue;
    const humans = lobby.members.some((m) => !m.player.isBot);
    const role = freeRoles(lobby)[0];
    if (role) {
      // Zonder echte speler blijft er een plek open, zodat er iemand bij kan.
      const open = freeRoles(lobby).length;
      if (!humans && open === 1 && ctx.rng(40) !== 0) continue;
      const bot = await recruit(ctx, lobby.kind, role, lobby.stake, lobby.country);
      if (!bot) continue;
      if (!(await tried(() => joinLobby(ctx, { playerId: bot.id, id: lobby.id, role, key: key() })))) continue;
      if (!(await prepare(ctx, bot, lobby.kind, role, lobby.stake))) await tried(() => leaveLobby(ctx, { playerId: bot.id, key: key() }));
    } else if (leader.player.isBot && lobby.members.every((m) => m.ready)) {
      // Lukt starten niet, dan sluit de bot zijn lobby.
      if (!(await tried(() => startLobby(ctx, { playerId: leader.playerId, shares: [], key: key() })))) await tried(() => leaveLobby(ctx, { playerId: leader.playerId, key: key() }));
    }
  }
}

/** Landen waar echte spelers zijn, zodat daar altijd iets te doen is. */
async function busyCountry(ctx: Ctx): Promise<string> {
  const humans = await db.player.groupBy({ by: ["country"], where: { isBot: false } });
  return pick(ctx, humans)?.country ?? "Nederland";
}

async function openNew(ctx: Ctx) {
  const country = await busyCountry(ctx);
  for (const kind of Object.keys(LOBBIES) as LobbyKindId[]) {
    if (await db.lobby.count({ where: { kind, country, doneAt: null, inviteOnly: false } })) continue;
    const stake = kind === "BATTLE" || kind === "CIRCUIT" ? 5_000n : 0n;
    const bot = await recruit(ctx, kind, "LEADER", stake, country);
    if (!bot) continue;
    if (!(await tried(() => openLobby(ctx, { playerId: bot.id, kind, stake: String(stake), key: key() })))) continue;
    if (!(await prepare(ctx, bot, kind, "LEADER", stake))) await tried(() => leaveLobby(ctx, { playerId: bot.id, key: key() }));
  }
}

async function challenges(ctx: Ctx) {
  const open = await db.challenge.findMany({ include: { creator: { select: { isBot: true, country: true } } }, orderBy: { createdAt: "asc" }, take: 60 });
  // Uitdagingen van echte spelers worden snel aangenomen, onder bots soms.
  for (const c of open.filter((x) => !x.creator.isBot || ctx.rng(200) === 0).slice(0, 5)) {
    const bot = pick(ctx, await db.player.findMany({ where: { isBot: true, id: { not: c.creatorId }, ...(c.kind === "RACE" ? { cars: { some: {} } } : {}) }, take: 80 }));
    if (!bot || !(await withCash(ctx, bot.id, c.stake))) continue;
    const car = c.kind === "RACE" ? await db.car.findFirst({ where: { playerId: bot.id, country: bot.country } }) : null;
    if (c.kind === "RACE" && !car) continue;
    await tried(() => accept(ctx, { playerId: bot.id, id: c.id, carId: car?.id ?? "", key: key() }));
  }
  if (open.filter((c) => c.creator.isBot && c.kind === "ARM").length < 6) {
    const bot = pick(ctx, await db.player.findMany({ where: { isBot: true, challenges: { none: {} } }, take: 80 }));
    const index = ctx.rng(4);
    if (bot && (await withCash(ctx, bot.id, ARM_CLASSES[index]!))) await tried(() => challenge(ctx, { playerId: bot.id, kind: "ARM", amount: String(index), carId: "", forCar: false, key: key() }));
  }
  if (open.filter((c) => c.creator.isBot && c.kind === "RACE").length < 5) {
    const car = pick(ctx, await db.car.findMany({ where: { player: { isBot: true, lobby: null, challenges: { none: {} } } }, include: { player: true }, take: 80 }));
    if (car && car.country === car.player.country && (await withCash(ctx, car.playerId, 2_000n))) {
      await tried(() => challenge(ctx, { playerId: car.playerId, kind: "RACE", amount: "2000", carId: car.id, forCar: ctx.rng(4) === 0, key: key() }));
    }
  }
}

async function gamble(ctx: Ctx) {
  const bot = pick(ctx, await db.player.findMany({ where: { isBot: true, accounts: { some: { kind: "CASH", balance: { gt: 2_000n } } } }, include: { accounts: true }, take: 80 }));
  if (!bot) return;
  const cash = bot.accounts.find((a) => a.kind === "CASH")!.balance;
  const bet = cash / 50n;
  const [game, choice] = pick(ctx, [["fruit", ""], ["roulette", "rood"], ["war", ""], ["punto", "speler"], ["number", "7"]] as const)!;
  if (ctx.rng(4) === 0 && cash > 10_000n) await tried(() => buyTickets(ctx, { playerId: bot.id, amount: String(1 + ctx.rng(5)), key: key() }));
  if (bet >= CASINO.minBet && bet <= CASINO.houseMaxBet) await tried(() => play(ctx, { playerId: bot.id, game, bet: String(bet), pick: choice, key: key() }));
}

export async function runBotGroups(ctx: Ctx): Promise<void> {
  await fillLobbies(ctx);
  await openNew(ctx);
  await challenges(ctx);
  await gamble(ctx);
}
