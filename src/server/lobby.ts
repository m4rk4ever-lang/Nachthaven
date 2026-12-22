import {
  DUNGEON, GROUP_FAIL, HIGHWAY, LOBBIES, LOBBY, LOBBY_ROLE_NAMES, ORGANIZED, RACE, WEAPONS, type CooldownAction, type LobbyKindId, type LobbyRole,
} from "@/config/balance";
import { Prisma, type Car, type Lobby, type LobbyMember, type Player } from "@/generated/prisma/client";
import { carModel } from "@/game/cars";
import { battleChanceBp, carQuality, divide, dungeonStrength, highwayChanceBp, organizedChanceBp, runDungeon } from "@/game/group";
import { formatMoney, formatNumber } from "@/game/format";
import { parseAmount } from "@/game/money";
import { between, betweenMoney, chance } from "@/game/random";
import { carSpeed, finishOrder } from "@/game/race";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { logGame } from "./game-log";
import { post, type Posting } from "./ledger";
import { usableCar } from "./race";
import { assertFree, assertNotHidden, useCooldown } from "./timers";

type Input = { playerId: string; key: string };
export interface Choice { rifles?: number; bullets?: number; tool?: keyof typeof ORGANIZED.tools; carId?: string }
const UUID = /^[0-9a-f-]{36}$/i;
export const isLobbyKind = (kind: string): kind is LobbyKindId => Object.hasOwn(LOBBIES, kind);
const good = (message: string): ActionResult => ({ tone: "goed", message });
const choiceOf = (m: LobbyMember) => m.choice as Choice;

async function lockLobby(tx: Tx, id: string): Promise<Lobby & { members: LobbyMember[] }> {
  await tx.$queryRaw`SELECT "id" FROM "Lobby" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const lobby = await tx.lobby.findUnique({ where: { id }, include: { members: { orderBy: { joinedAt: "asc" } } } });
  if (!lobby || lobby.doneAt) throw new GameError("Deze lobby is er niet meer.");
  return lobby;
}
const freeRoles = (lobby: { kind: LobbyKindId; members: { role: string }[] }) => {
  const taken = lobby.members.map((m) => m.role);
  return LOBBIES[lobby.kind].roles.filter((r) => {
    const i = taken.indexOf(r);
    if (i >= 0) taken.splice(i, 1);
    return i < 0;
  }) as LobbyRole[];
};
export { freeRoles };

export async function openLobby(
  ctx: Ctx,
  { playerId, key, kind, stake: raw = "", inviteOnly = false }: Input & { kind: string; stake?: string; inviteOnly?: boolean },
): Promise<ActionResult> {
  if (!isLobbyKind(kind)) throw new GameError("Dit bestaat niet.");
  const betting = kind === "BATTLE" || kind === "CIRCUIT";
  const stake = betting ? parseAmount(raw) : 0n;
  if (stake === null || (betting && (stake < LOBBY.minStake || stake > LOBBY.maxStake))) throw new GameError(`Kies een inzet van ${formatMoney(LOBBY.minStake)} tot en met ${formatMoney(LOBBY.maxStake)}.`);
  return runPlayerAction(ctx, { playerId, key, action: "lobby:open" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    if (await tx.lobbyMember.findUnique({ where: { playerId } })) throw new GameError("Je zit al in een lobby.");
    await tx.lobby.create({
      data: {
        kind, stake, inviteOnly, country: player.country, leaderName: player.name, createdAt: now, invited: [], players: [],
        members: { create: { playerId, role: "LEADER", choice: {}, joinedAt: now } },
      },
    });
    return good(`${LOBBIES[kind].name}: je lobby staat open. Kies je bijdrage en meld je gereed.`);
  });
}

export async function joinLobby(ctx: Ctx, { playerId, key, id, role }: Input & { id: string; role: string }): Promise<ActionResult> {
  if (!UUID.test(id)) throw new GameError("Deze lobby is er niet meer.");
  return runPlayerAction(ctx, { playerId, key, action: "lobby:join" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    if (await tx.lobbyMember.findUnique({ where: { playerId } })) throw new GameError("Je zit al in een lobby.");
    const lobby = await lockLobby(tx, id);
    if (lobby.inviteOnly && !lobby.invited.includes(playerId)) throw new GameError("Je bent niet uitgenodigd voor deze lobby.");
    if (lobby.country !== player.country) throw new GameError(`Deze lobby is in ${lobby.country}. Reis daar eerst heen.`);
    const free = freeRoles(lobby);
    const chosen = free.find((r) => r === role);
    if (!chosen) throw new GameError("Deze plek is al bezet.");
    await tx.lobbyMember.create({ data: { playerId, lobbyId: id, role: chosen, choice: {}, joinedAt: now } });
    return good(`Je doet mee als ${LOBBY_ROLE_NAMES[chosen].toLowerCase()}. Kies je bijdrage en meld je gereed.`);
  });
}

export async function invite(ctx: Ctx, { playerId, key, name }: Input & { name: string }): Promise<ActionResult> {
  const target = await db.player.findUnique({ where: { nameKey: name.trim().toLowerCase() } });
  if (!target || target.id === playerId) throw new GameError("Deze speler bestaat niet.");
  return runPlayerAction(ctx, { playerId, key, action: "lobby:invite" }, async (tx) => {
    const me = await tx.lobbyMember.findUnique({ where: { playerId } });
    if (me?.role !== "LEADER") throw new GameError("Alleen de leider kan uitnodigen.");
    const lobby = await lockLobby(tx, me.lobbyId);
    if (lobby.invited.includes(target.id)) throw new GameError(`${target.name} is al uitgenodigd.`);
    if (lobby.invited.length >= 50) throw new GameError("Je hebt al genoeg spelers uitgenodigd.");
    await tx.lobby.update({ where: { id: lobby.id }, data: { invited: { push: target.id } } });
    return good(`${target.name} is uitgenodigd.`);
  });
}

const whole = (raw: unknown, min: number, max: number, what: string) => {
  const n = typeof raw === "string" && /^\d{1,5}$/.test(raw.trim()) ? Number(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isInteger(n) || n < min || n > max) throw new GameError(`Kies ${formatNumber(min)} tot ${formatNumber(max)} ${what}.`);
  return n;
};

/** Legt de bijdrage vast en meldt gereed. Betalen gebeurt pas bij de start. */
export async function getReady(ctx: Ctx, { playerId, key, choice: raw }: Input & { choice: Record<string, string> }): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "lobby:ready" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const me = await tx.lobbyMember.findUnique({ where: { playerId } });
    if (!me) throw new GameError("Je zit niet in een lobby.");
    const lobby = await lockLobby(tx, me.lobbyId);
    const choice: Choice = {};
    if (lobby.kind === "ORGANIZED" && me.role === "WEAPONS") {
      choice.rifles = whole(raw.rifles, 1, ORGANIZED.rifle.max, "geweren");
      choice.bullets = whole(raw.bullets, ORGANIZED.bullets.min, ORGANIZED.bullets.max, "kogels");
    }
    if (lobby.kind === "ORGANIZED" && me.role === "CODE") {
      if (raw.tool !== "machine" && raw.tool !== "watch") throw new GameError("Kies een decodeermachine of een horloge.");
      choice.tool = raw.tool;
    }
    if (lobby.kind === "HIGHWAY" && me.role === "LEADER") choice.bullets = whole(raw.bullets, HIGHWAY.bullets.min, HIGHWAY.bullets.max, "kogels");
    if (lobby.kind === "DUNGEON") choice.bullets = whole(raw.bullets, DUNGEON.bullets.min, DUNGEON.bullets.max, "kogels");
    if (me.role === "DRIVER" || lobby.kind === "CIRCUIT") choice.carId = (await usableCar(tx, playerId, lobby.country, raw.carId ?? "")).id;
    if (choice.bullets && player.bullets < choice.bullets) throw new GameError(`Je hebt maar ${formatNumber(player.bullets)} kogels.`);
    await tx.lobbyMember.update({ where: { playerId }, data: { ready: true, choice: choice as Prisma.InputJsonObject } });
    return good("Je bent gereed.");
  });
}

export async function leaveLobby(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "lobby:leave" }, async (tx) => {
    const me = await tx.lobbyMember.findUnique({ where: { playerId } });
    if (!me) throw new GameError("Je zit niet in een lobby.");
    const lobby = await lockLobby(tx, me.lobbyId);
    // Zonder leider valt de lobby uit elkaar. Er is nog niets betaald.
    if (me.role === "LEADER") await tx.lobby.delete({ where: { id: lobby.id } });
    else await tx.lobbyMember.delete({ where: { playerId } });
    return { tone: "neutraal", message: me.role === "LEADER" ? "Je lobby is gesloten." : "Je hebt de lobby verlaten." };
  });
}

interface Crew { tx: Tx; ctx: Ctx; now: Date; lobby: Lobby; members: (LobbyMember & { player: Player })[] }
const cash = (playerId: string, amount: bigint): Posting => ({ account: { playerId, kind: "CASH" }, amount });

/** Rekent de kosten van een deelnemer af. Bij te weinig geld start er niets. */
async function charge({ tx, now }: Crew, player: Player, amount: bigint, what: string, to: "PUT_GROEP" | "KLUIS_UITDAGING" = "PUT_GROEP") {
  if (amount === 0n) return;
  const { balance } = await tx.account.findUniqueOrThrow({ where: { playerId_kind: { playerId: player.id, kind: "CASH" } } });
  if (balance < amount) throw new GameError(`${player.name} heeft niet genoeg contant geld (${formatMoney(amount)}).`);
  await post(tx, now, "GROEP_KOSTEN", [cash(player.id, -amount), { account: { system: to }, amount }], what);
}
async function spendBullets({ tx }: Crew, player: Player, count: number) {
  if (player.bullets < count) throw new GameError(`${player.name} heeft niet genoeg kogels.`);
  await tx.player.update({ where: { id: player.id }, data: { bullets: { decrement: count } } });
}
const points = ({ tx, members }: Crew, amount: number) =>
  tx.player.updateMany({ where: { id: { in: members.map((m) => m.playerId) } }, data: { rankPoints: { increment: amount } } });
const quality = (car: Car) => carQuality(carModel(car.modelId)!.price, car.damage);

async function robbed(crew: Crew, won: boolean, loot: bigint, percents: number[], rank: number, car: Car): Promise<string> {
  const { tx, ctx, now, members, lobby } = crew;
  if (won) {
    const parts = divide(loot, percents);
    await post(tx, now, "GROEP_BUIT", [{ account: { system: "BRON_GROEP" }, amount: -loot }, ...members.map((m, i) => cash(m.playerId, parts[i]!)).filter((p) => p.amount > 0n)], LOBBIES[lobby.kind].name);
    await points(crew, rank);
    return `Gelukt. Buit ${formatMoney(loot)}: ${members.map((m, i) => `${m.player.name} ${formatMoney(parts[i]!)}`).join(", ")}.`;
  }
  await tx.car.update({ where: { id: car.id }, data: { damage: Math.min(99, car.damage + GROUP_FAIL.carDamage) } });
  const caught: string[] = [];
  for (const m of members) {
    if (!chance(ctx.rng, GROUP_FAIL.jailChanceBp)) continue;
    const seconds = between(ctx.rng, GROUP_FAIL.jailSeconds.min, GROUP_FAIL.jailSeconds.max);
    await tx.jailStay.create({ data: { playerId: m.playerId, reason: LOBBIES[lobby.kind].name, startedAt: now, until: new Date(now.getTime() + seconds * 1_000) } });
    caught.push(m.player.name);
  }
  return `Mislukt. ${caught.length > 0 ? `Gepakt: ${caught.join(", ")}.` : "Iedereen kwam weg."}`;
}

const RUN: Record<LobbyKindId, (crew: Crew, shares: number[]) => Promise<string>> = {
  async ORGANIZED(crew, shares) {
    const by = (role: LobbyRole) => crew.members.find((m) => m.role === role)!;
    const [leader, weapons, code, driver] = [by("LEADER"), by("WEAPONS"), by("CODE"), by("DRIVER")];
    const { rifles = 1, bullets = 1 } = choiceOf(weapons);
    const tool = choiceOf(code).tool ?? "watch";
    const car = await usableCar(crew.tx, driver.playerId, crew.lobby.country, choiceOf(driver).carId ?? "");
    await charge(crew, leader.player, ORGANIZED.leaderCost, "Voorbereiding");
    await charge(crew, weapons.player, ORGANIZED.rifle.price * BigInt(rifles), `${rifles} geweren`);
    await charge(crew, code.player, ORGANIZED.tools[tool].price, ORGANIZED.tools[tool].name);
    await spendBullets(crew, weapons.player, bullets);
    const won = chance(crew.ctx.rng, organizedChanceBp(rifles, bullets, tool, quality(car)));
    const loot = (betweenMoney(crew.ctx.rng, ORGANIZED.loot.min, ORGANIZED.loot.max) * BigInt(ORGANIZED.tools[tool].lootBp)) / 10_000n;
    return robbed({ ...crew, members: [leader, weapons, code, driver] }, won, loot, shares, ORGANIZED.rankPoints, car);
  },
  async HIGHWAY(crew, shares) {
    const [leader, driver] = [crew.members.find((m) => m.role === "LEADER")!, crew.members.find((m) => m.role === "DRIVER")!];
    const bullets = choiceOf(leader).bullets ?? 1;
    const car = await usableCar(crew.tx, driver.playerId, crew.lobby.country, choiceOf(driver).carId ?? "");
    await charge(crew, leader.player, HIGHWAY.weaponPrice, "Wapens");
    await spendBullets(crew, leader.player, bullets);
    const won = chance(crew.ctx.rng, highwayChanceBp(bullets, quality(car)));
    return robbed({ ...crew, members: [leader, driver] }, won, betweenMoney(crew.ctx.rng, HIGHWAY.loot.min, HIGHWAY.loot.max), shares, HIGHWAY.rankPoints, car);
  },
  async DUNGEON(crew) {
    for (const m of crew.members) {
      const armed = await crew.tx.item.count({ where: { playerId: m.playerId, itemId: { in: WEAPONS.map((w) => w.id) }, quantity: { gt: 0 } } });
      if (armed === 0) throw new GameError(`${m.player.name} heeft geen wapen.`);
      await spendBullets(crew, m.player, choiceOf(m).bullets ?? DUNGEON.bullets.min);
    }
    const strength = dungeonStrength(crew.members.map((m) => ({ bullets: choiceOf(m).bullets ?? DUNGEON.bullets.min, power: m.player.power })));
    const { beaten, reward } = runDungeon(strength, crew.ctx.rng);
    if (reward > 0n) {
      const parts = divide(reward, crew.members.map(() => 20));
      await post(crew.tx, crew.now, "GROEP_BUIT", [{ account: { system: "BRON_GROEP" }, amount: -reward }, ...crew.members.map((m, i) => cash(m.playerId, parts[i]!))], "Heroic dungeon");
    }
    if (beaten > 0) await points(crew, beaten * DUNGEON.rankPointsPerBoss);
    return `${beaten} van ${DUNGEON.bosses.length} bazen verslagen. Beloning ${formatMoney(reward)}, gelijk verdeeld.`;
  },
  async BATTLE(crew) {
    const { stake } = crew.lobby;
    for (const m of crew.members) await charge(crew, m.player, stake, "Heroic battle", "KLUIS_UITDAGING");
    const [a, b] = [[crew.members[0]!, crew.members[2]!], [crew.members[1]!, crew.members[3]!]];
    const power = (team: typeof a) => team.reduce((n, m) => n + m.player.power, 0);
    const winners = chance(crew.ctx.rng, battleChanceBp(power(a), power(b))) ? a : b;
    await post(crew.tx, crew.now, "HEROIC_BATTLE", [{ account: { system: "KLUIS_UITDAGING" }, amount: -stake * 4n }, ...winners.map((m) => cash(m.playerId, stake * 2n))]);
    return `${winners.map((m) => m.player.name).join(" en ")} winnen en verdubbelen hun inzet van ${formatMoney(stake)}.`;
  },
  async CIRCUIT(crew) {
    const { stake } = crew.lobby;
    const cars: Car[] = [];
    for (const m of crew.members) {
      cars.push(await usableCar(crew.tx, m.playerId, crew.lobby.country, choiceOf(m).carId ?? ""));
      await charge(crew, m.player, stake, "Circuit", "KLUIS_UITDAGING");
    }
    const order = finishOrder(cars.map(carSpeed), crew.ctx.rng);
    const pot = stake * BigInt(crew.members.length);
    const prizes = divide(pot, [...RACE.circuitPrizes]);
    await post(crew.tx, crew.now, "CIRCUIT", [{ account: { system: "KLUIS_UITDAGING" }, amount: -pot }, ...prizes.map((amount, i) => cash(crew.members[order[i]!]!.playerId, amount))]);
    for (const car of cars) await crew.tx.car.update({ where: { id: car.id }, data: { damage: Math.min(99, car.damage + between(crew.ctx.rng, RACE.damage.min, RACE.damage.max)) } });
    return prizes.map((amount, i) => `${i + 1}. ${crew.members[order[i]!]!.player.name} ${formatMoney(amount)}`).join(", ");
  },
};

/** Alleen de leider start. Alles gebeurt in één transactie: iedereen betaalt en krijgt, of niemand. */
export async function startLobby(ctx: Ctx, { playerId, key, shares: raw }: Input & { shares: string[] }): Promise<ActionResult> {
  const me = await db.lobbyMember.findUnique({ where: { playerId }, include: { lobby: { include: { members: true } } } });
  if (!me) throw new GameError("Je zit niet in een lobby.");
  if (me.role !== "LEADER") throw new GameError("Alleen de leider kan starten.");
  const expected = me.lobby.members.map((m) => m.playerId).sort();
  return runPlayerAction(ctx, { playerId, others: expected.filter((id) => id !== playerId), key, action: "lobby:start" }, async (tx, _player, now, players) => {
    const lobby = await lockLobby(tx, me.lobbyId);
    if (lobby.members.map((m) => m.playerId).sort().join() !== expected.join()) throw new GameError("Er veranderde net iets in de lobby. Probeer het opnieuw.");
    const rules = LOBBIES[lobby.kind];
    if (lobby.members.length < rules.min) throw new GameError(`Je hebt ${rules.min} spelers nodig. Er zijn er ${lobby.members.length}.`);
    const waiting = lobby.members.filter((m) => !m.ready).map((m) => players.get(m.playerId)!.name);
    if (waiting.length > 0) throw new GameError(`Nog niet gereed: ${waiting.join(", ")}.`);

    const defaults = lobby.kind === "ORGANIZED" ? Object.values(ORGANIZED.shares) : lobby.kind === "HIGHWAY" ? Object.values(HIGHWAY.shares) : [];
    const shares = raw.length === defaults.length && raw.every((s) => s !== "") ? raw.map((s) => (/^\d{1,3}$/.test(s.trim()) ? Number(s) : NaN)) : [...defaults];
    if (defaults.length > 0 && (shares.some(Number.isNaN) || shares.reduce((a, b) => a + b, 0) !== 100)) throw new GameError("De verdeling moet samen 100% zijn.");

    const members = lobby.members.map((m) => ({ ...m, player: players.get(m.playerId)! }));
    for (const m of members) {
      if (m.player.country !== lobby.country) throw new GameError(`${m.player.name} is niet meer in ${lobby.country}.`);
      try {
        await assertFree(tx, m.playerId, now);
        assertNotHidden(m.player, now);
        if (rules.cooldown) await useCooldown(tx, m.playerId, rules.cooldown as CooldownAction, now);
      } catch (error) {
        if (error instanceof GameError && m.playerId !== playerId) throw new GameError(`${m.player.name} kan nu niet meedoen: gevangenis, onderduiken of wachttijd.`);
        throw error;
      }
    }
    const result = await RUN[lobby.kind]({ tx, ctx, now, lobby, members }, shares);
    await tx.lobbyMember.deleteMany({ where: { lobbyId: lobby.id } });
    await tx.lobby.update({ where: { id: lobby.id }, data: { doneAt: now, result, players: members.map((m) => m.player.name) } });
    await logGame(tx, lobby.kind === "CIRCUIT" ? "RACE" : "GROEP", `${rules.name} van ${lobby.leaderName}: ${result}`, now);
    return { tone: result.startsWith("Mislukt") ? "slecht" : "goed", message: result };
  });
}

/** Ruimt lobby's op die te lang openstaan. Er is nog niets betaald. */
export const expireLobbies = (tx: Tx, now: Date) => tx.lobby.deleteMany({ where: { doneAt: null, createdAt: { lt: new Date(now.getTime() - LOBBY.hours * 3_600_000) } } });
