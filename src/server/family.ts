import {
  BP, BUILDINGS, FAMILY, FAMILY_FORUM, FAMILY_ROLE_NAMES, FAMILY_ROLES, FAMILY_WAR, RANKS, type BuildingId, type FamilyRight, type FamilyRoleId,
} from "@/config/balance";
import { Prisma, type Family, type FamilyMember, type Player } from "@/generated/prisma/client";
import { carModel } from "@/game/cars";
import {
  bulletsForCar, crusherCapacity, describeDamage, energyPerHour, incomePerHour, maxMembers, may, outranks, splitFamilyMoney, wagePerMember, warDamage,
} from "@/game/family";
import { formatMoney, formatNumber } from "@/game/format";
import { parseAmount } from "@/game/money";
import { rankIndex } from "@/game/ranks";
import { lockPlayers, runPlayerAction, type ActionResult } from "./action";
import { countOrThrow } from "./combat";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { post, type Posting } from "./ledger";
import { assertCarFree } from "./race";
import { assertFree, assertNotHidden, useCooldown } from "./timers";

type Input = { playerId: string; key: string };
const HOUR = 3_600_000;
const good = (message: string): ActionResult => ({ tone: "goed", message });

/** Families altijd ná spelers locken, op volgorde van id. */
async function lockFamilies(tx: Tx, ids: string[]): Promise<Map<string, Family>> {
  await tx.$queryRaw`SELECT "id" FROM "Family" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "id" FOR UPDATE`;
  return new Map((await tx.family.findMany({ where: { id: { in: ids } } })).map((f) => [f.id, f]));
}

interface Mine { family: Family; member: FamilyMember; families: Map<string, Family> }
/** Mijn familie, gelockt en met gecontroleerd recht. */
async function mine(tx: Tx, playerId: string, right?: FamilyRight, others: string[] = []): Promise<Mine> {
  const before = await tx.familyMember.findUnique({ where: { playerId } });
  if (!before) throw new GameError("Je zit niet in een familie.");
  const families = await lockFamilies(tx, [before.familyId, ...others]);
  const member = await tx.familyMember.findUnique({ where: { playerId } });
  const family = families.get(before.familyId);
  if (!member || member.familyId !== before.familyId || !family || family.endedAt) throw new GameError("Je zit niet meer in deze familie.");
  if (right && !may(member.role, right)) throw new GameError("Je rol in de familie heeft dit recht niet.");
  return { family, member, families };
}

export async function findFamily(name: string): Promise<Family> {
  const family = await db.family.findUnique({ where: { nameKey: name.trim().toLowerCase() } });
  if (!family) throw new GameError("Deze familie bestaat niet.");
  return family;
}

function familyName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < FAMILY.nameMin || name.length > FAMILY.nameMax || !/^[A-Za-zÀ-ÿ0-9 '_-]+$/.test(name)) {
    throw new GameError(`Kies een naam van ${FAMILY.nameMin} tot ${FAMILY.nameMax} letters of cijfers.`);
  }
  return name;
}

const isTaken = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** Zonder kosten. Voor `foundFamily` en voor de families van bots. */
export async function createFamily(tx: Tx, now: Date, ownerId: string, name: string, isBot = false) {
  const family = await tx.family.create({
    data: {
      name, nameKey: name.toLowerCase(), isBot, createdAt: now, newUntil: new Date(now.getTime() + FAMILY.newHours * HOUR),
      ...FAMILY.start, account: { create: { kind: "FAMILY" } },
      members: { create: { playerId: ownerId, role: "OWNER", joinedAt: now } },
    },
  });
  await tx.familyApplication.deleteMany({ where: { playerId: ownerId } });
  return family;
}

export async function foundFamily(ctx: Ctx, { playerId, key, name: raw }: Input & { name: string }): Promise<ActionResult> {
  const name = familyName(raw);
  try {
    return await runPlayerAction(ctx, { playerId, key, action: "family:found" }, async (tx, player, now) => {
      await assertFree(tx, playerId, now);
      if (await tx.familyMember.findUnique({ where: { playerId } })) throw new GameError("Je zit al in een familie.");
      if (rankIndex(player.rankPoints) < FAMILY.minRankIndex) throw new GameError(`Je moet minimaal ${RANKS[FAMILY.minRankIndex]!.name} zijn.`);
      await post(tx, now, "FAMILIE_OPGERICHT", [
        { account: { playerId, kind: "CASH" }, amount: -FAMILY.price },
        { account: { system: "PUT_FAMILIE" }, amount: FAMILY.price },
      ], name);
      await createFamily(tx, now, playerId, name);
      return good(`${name} is opgericht. Jij bent de owner.`);
    });
  } catch (error) {
    if (isTaken(error)) throw new GameError("Deze familienaam is al bezet.");
    throw error;
  }
}

export async function applyToFamily(ctx: Ctx, { playerId, key, name }: Input & { name: string }): Promise<ActionResult> {
  const family = await findFamily(name);
  return runPlayerAction(ctx, { playerId, key, action: "family:apply" }, async (tx, _player, now) => {
    if (await tx.familyMember.findUnique({ where: { playerId } })) throw new GameError("Je zit al in een familie.");
    const id = { playerId, familyId: family.id };
    await tx.familyApplication.upsert({ where: { playerId_familyId: id }, create: { ...id, createdAt: now }, update: {} });
    return good(`Je aanmelding bij ${family.name} is verstuurd.`);
  });
}

export async function handleApplication(ctx: Ctx, { playerId, key, id, accept }: Input & { id: string; accept: boolean }): Promise<ActionResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || id === playerId) throw new GameError("Deze aanmelding bestaat niet meer.");
  return runPlayerAction(ctx, { playerId, others: [id], key, action: "family:handle" }, async (tx, _player, now, players) => {
    const { family } = await mine(tx, playerId, "recruit");
    const { count } = await tx.familyApplication.deleteMany({ where: { playerId: id, familyId: family.id } });
    if (count === 0) throw new GameError("Deze aanmelding bestaat niet meer.");
    const name = players.get(id)!.name;
    if (!accept) return { tone: "neutraal", message: `${name} is afgewezen.` };
    await join(tx, now, family, id);
    return good(`${name} hoort nu bij de familie.`);
  });
}

/** Speler en familie moeten gelockt zijn. */
export async function join(tx: Tx, now: Date, family: Family, playerId: string) {
  if (await tx.familyMember.findUnique({ where: { playerId } })) throw new GameError("Deze speler zit al in een familie.");
  if ((await tx.familyMember.count({ where: { familyId: family.id } })) >= maxMembers(family.houses)) {
    throw new GameError("Alle huizen zijn vol. Bouw eerst een huis.");
  }
  await tx.familyMember.create({ data: { playerId, familyId: family.id, joinedAt: now } });
  await tx.familyApplication.deleteMany({ where: { playerId } });
}

export async function manageMember(
  ctx: Ctx,
  { playerId, key, id, what }: Input & { id: string; what: "kick" | FamilyRoleId },
): Promise<ActionResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || id === playerId) throw new GameError("Kies een ander lid.");
  if (what !== "kick" && !FAMILY_ROLES.includes(what)) throw new GameError("Deze rol bestaat niet.");
  return runPlayerAction(ctx, { playerId, others: [id], key, action: "family:manage" }, async (tx, _player, _now, players) => {
    const { family, member } = await mine(tx, playerId, what === "kick" ? "kick" : "roles");
    const target = await tx.familyMember.findFirst({ where: { playerId: id, familyId: family.id } });
    if (!target) throw new GameError("Deze speler zit niet in je familie.");
    if (!outranks(member.role, target.role)) throw new GameError("Dit kan alleen bij leden met een lagere rol.");
    const name = players.get(id)!.name;
    if (what === "kick") {
      await tx.familyMember.delete({ where: { playerId: id } });
      return { tone: "neutraal", message: `${name} is uit de familie gezet.` };
    }
    // Alleen de owner kan de familie overdragen. Hij wordt dan leader.
    if (what === "OWNER" && member.role === "OWNER") {
      await tx.familyMember.update({ where: { playerId }, data: { role: "LEADER" } });
    } else if (!outranks(member.role, what)) {
      throw new GameError("Je kunt alleen een lagere rol geven dan die van jezelf.");
    }
    await tx.familyMember.update({ where: { playerId: id }, data: { role: what } });
    return good(`${name} is nu ${FAMILY_ROLE_NAMES[what].toLowerCase()}.`);
  });
}

export async function leaveFamily(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "family:leave" }, async (tx) => {
    const { family, member } = await mine(tx, playerId);
    if (member.role === "OWNER") throw new GameError("Draag de familie eerst over, of hef haar op.");
    await tx.familyMember.delete({ where: { playerId } });
    return { tone: "neutraal", message: `Je hebt ${family.name} verlaten.` };
  });
}

/** Beëindigt een familie. Het geld moet al verdeeld zijn. */
async function end(tx: Tx, now: Date, familyId: string) {
  await tx.familyMember.deleteMany({ where: { familyId } });
  await tx.familyApplication.deleteMany({ where: { familyId } });
  await tx.family.update({ where: { id: familyId }, data: { endedAt: now, nameKey: null } });
}
const bankOf = async (tx: Tx, familyId: string) => (await tx.account.findUniqueOrThrow({ where: { familyId } })).balance;

export async function disbandFamily(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "family:disband" }, async (tx, _player, now) => {
    const { family } = await mine(tx, playerId, "disband");
    if ((await tx.familyMember.count({ where: { familyId: family.id } })) > 1) throw new GameError("Er zitten nog leden in de familie. Zet ze er eerst uit, of draag de familie over.");
    if ((await bankOf(tx, family.id)) > 0n) throw new GameError("Haal eerst het geld van de familiebank.");
    await end(tx, now, family.id);
    return { tone: "neutraal", message: `${family.name} is opgeheven.` };
  });
}

/** Van je eigen bank naar een familiebank. Dat mag ook bij een andere familie. */
export async function depositToFamily(ctx: Ctx, { playerId, key, name, amount: raw }: Input & { name: string; amount: string }): Promise<ActionResult> {
  const amount = parseAmount(raw);
  if (!amount) throw new GameError("Vul een heel bedrag in, hoger dan nul.");
  const { id } = await findFamily(name);
  return runPlayerAction(ctx, { playerId, key, action: "family:deposit" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const user = await tx.user.findUniqueOrThrow({ where: { id: player.userId } });
    if (!user.emailVerifiedAt) throw new GameError("Bevestig eerst je e-mailadres. Daarna kun je overmaken.");
    const family = (await lockFamilies(tx, [id])).get(id)!;
    if (family.endedAt) throw new GameError("Deze familie bestaat niet meer.");
    await post(tx, now, "FAMILIE_STORTING", [
      { account: { playerId, kind: "BANK" }, amount: -amount },
      { account: { familyId: id }, amount },
    ], player.name);
    return good(`${formatMoney(amount)} op de bank van ${family.name} gezet.`);
  });
}

function toMember(player: Player, amount: bigint): Posting[] {
  const { cash, bank } = splitFamilyMoney(amount, player.type);
  const postings: Posting[] = [
    { account: { playerId: player.id, kind: "CASH" }, amount: cash },
    { account: { playerId: player.id, kind: "BANK" }, amount: bank },
  ];
  return postings.filter((p) => p.amount > 0n);
}

export async function payMember(ctx: Ctx, { playerId, key, name, amount: raw }: Input & { name: string; amount: string }): Promise<ActionResult> {
  const amount = parseAmount(raw);
  if (!amount) throw new GameError("Vul een heel bedrag in, hoger dan nul.");
  const target = await db.player.findUnique({ where: { nameKey: name.trim().toLowerCase() } });
  if (!target) throw new GameError("Deze speler bestaat niet.");
  return runPlayerAction(ctx, { playerId, others: [target.id], key, action: "family:pay" }, async (tx, player, now) => {
    const { family } = await mine(tx, playerId, "payout");
    if (!(await tx.familyMember.findFirst({ where: { playerId: target.id, familyId: family.id } }))) throw new GameError(`${target.name} zit niet in je familie.`);
    await post(tx, now, "FAMILIE_UITBETALING", [{ account: { familyId: family.id }, amount: -amount }, ...toMember(target, amount)], `${player.name} aan ${target.name}`);
    return good(`${formatMoney(amount)} uitbetaald aan ${target.name}.`);
  });
}

export async function build(ctx: Ctx, { playerId, key, what, amount: raw }: Input & { what: string; amount: string }): Promise<ActionResult> {
  const amount = countOrThrow(raw);
  const energy = what === "energy";
  if (!energy && !Object.hasOwn(BUILDINGS, what)) throw new GameError("Dit kun je niet bouwen.");
  return runPlayerAction(ctx, { playerId, key, action: "family:build" }, async (tx, player, now) => {
    const { family } = await mine(tx, playerId, "build");
    const id = what as BuildingId;
    const item = energy ? { name: "energie", price: FAMILY.energyPrice, max: FAMILY.maxEnergy } : BUILDINGS[id];
    const have = energy ? family.energy : family[id];
    if (have + amount > item.max) throw new GameError(`Het maximum is ${formatNumber(item.max)}. Je familie heeft er ${formatNumber(have)}.`);
    const cost = item.price * BigInt(amount);
    await post(tx, now, energy ? "FAMILIE_ENERGIE" : "FAMILIE_BOUW", [
      { account: { familyId: family.id }, amount: -cost },
      { account: { system: energy ? "PUT_ENERGIE" : "PUT_FAMILIE" }, amount: cost },
    ], `${player.name}: ${amount}x ${item.name}`);
    await tx.family.update({ where: { id: family.id }, data: { [energy ? "energy" : id]: { increment: amount } } });
    return good(`${formatNumber(amount)}x ${item.name.toLowerCase()} gekocht voor ${formatMoney(cost)}.`);
  });
}

export async function setWage(ctx: Ctx, { playerId, key, amount: raw }: Input & { amount: string }): Promise<ActionResult> {
  const wagePerShare = raw.trim() === "0" ? 0n : parseAmount(raw);
  if (wagePerShare === null || wagePerShare > FAMILY.maxWagePerShare) throw new GameError(`Kies een bedrag van $0 tot en met ${formatMoney(FAMILY.maxWagePerShare)}.`);
  return runPlayerAction(ctx, { playerId, key, action: "family:wage" }, async (tx) => {
    const { family } = await mine(tx, playerId, "wage");
    await tx.family.update({ where: { id: family.id }, data: { wagePerShare } });
    return good(`Het uurloon is nu ${formatMoney(wagePerShare)} per aandeel.`);
  });
}

export async function setFamilyBio(ctx: Ctx, { playerId, key, bio: raw }: Input & { bio: string }): Promise<ActionResult> {
  const bio = raw.replaceAll("\r\n", "\n").trim();
  if (bio.length > FAMILY.bioMax) throw new GameError(`Gebruik maximaal ${formatNumber(FAMILY.bioMax)} tekens.`);
  return runPlayerAction(ctx, { playerId, key, action: "family:bio" }, async (tx) => {
    const { family } = await mine(tx, playerId, "profile");
    await tx.family.update({ where: { id: family.id }, data: { bio } });
    return good("Familieprofiel opgeslagen.");
  });
}

/** Van auto naar kogels, met een maximum per uur voor de hele familie. */
export async function crushCar(ctx: Ctx, { playerId, key, carId }: Input & { carId: string }): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "family:crush" }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    const { family } = await mine(tx, playerId);
    if (family.crusher === 0) throw new GameError("Je familie heeft nog geen crusher.");
    const car = /^[0-9a-f-]{36}$/i.test(carId) ? await tx.car.findFirst({ where: { id: carId, playerId } }) : null;
    const model = car && carModel(car.modelId);
    if (!car || !model) throw new GameError("Deze auto heb je niet meer.");
    await assertCarFree(tx, playerId, car.id);
    const hour = new Date(Math.floor(now.getTime() / HOUR) * HOUR);
    const used = family.crusherHour?.getTime() === hour.getTime() ? family.crusherUsed : 0;
    if (used >= crusherCapacity(family.crusher)) throw new GameError("De crusher zit vol. Volgend uur is er weer plek.");
    await tx.family.update({ where: { id: family.id }, data: { crusherHour: hour, crusherUsed: used + 1 } });
    await tx.car.delete({ where: { id: car.id } });
    const bullets = bulletsForCar(model.price, car.damage);
    await tx.player.update({ where: { id: playerId }, data: { bullets: { increment: bullets } } });
    return good(`${model.name} gecrusht. Je krijgt ${formatNumber(bullets)} kogels.`);
  });
}

export async function attackFamily(ctx: Ctx, { playerId, key, name, bullets: raw }: Input & { name: string; bullets: string }): Promise<ActionResult> {
  const bullets = countOrThrow(raw);
  if (bullets < FAMILY_WAR.minBullets) throw new GameError(`Gebruik minimaal ${FAMILY_WAR.minBullets} kogels.`);
  const target = await findFamily(name);
  return runPlayerAction(ctx, { playerId, key, action: "family:attack" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    assertNotHidden(player, now);
    const { family, families } = await mine(tx, playerId, "attack", [target.id]);
    const defender = families.get(target.id)!;
    if (defender.id === family.id) throw new GameError("Je kunt je eigen familie niet aanvallen.");
    if (defender.endedAt) throw new GameError("Deze familie bestaat niet meer.");
    if (defender.newUntil && defender.newUntil > now) throw new GameError(`${defender.name} is nieuw en nog beschermd.`);
    if (player.bullets < bullets) throw new GameError(`Je hebt maar ${formatNumber(player.bullets)} kogels.`);
    await useCooldown(tx, playerId, "familyWar", now);

    const { left, lost, fallen } = warDamage(defender, bullets);
    const damage = describeDamage(lost);
    await tx.player.update({ where: { id: playerId }, data: { bullets: { decrement: bullets }, rankPoints: { increment: FAMILY_WAR.rankPoints } } });
    await tx.family.update({ where: { id: family.id }, data: { newUntil: null } });
    await tx.family.update({ where: { id: defender.id }, data: { walls: left.walls, houses: left.houses, shares: left.shares, energy: left.energy } });
    await tx.familyAttack.create({ data: { attackerId: family.id, defenderId: defender.id, playerName: player.name, bullets, damage, fallen, createdAt: now } });
    if (!fallen) return good(`${defender.name} verliest: ${damage}.`);

    const bank = await bankOf(tx, defender.id);
    const prize = (bank * BigInt(FAMILY_WAR.winnerShareBp)) / BigInt(BP);
    const postings: Posting[] = [
      { account: { familyId: defender.id }, amount: -bank },
      { account: { familyId: family.id }, amount: prize },
      { account: { system: "PUT_OORLOG" }, amount: bank - prize },
    ];
    if (bank > 0n) await post(tx, now, "FAMILIE_GEVALLEN", postings.filter((p) => p.amount !== 0n), defender.name);
    await end(tx, now, defender.id);
    return good(`${defender.name} is gevallen. Je familie krijgt ${formatMoney(prize)}.`);
  });
}

export async function postOnForum(
  ctx: Ctx,
  { playerId, key, topicId, title: rawTitle, body: rawBody }: Input & { topicId: string; title: string; body: string },
): Promise<ActionResult> {
  const body = rawBody.replaceAll("\r\n", "\n").trim();
  const title = rawTitle.trim();
  if (!body || body.length > FAMILY_FORUM.bodyMax) throw new GameError(`Schrijf een bericht van maximaal ${formatNumber(FAMILY_FORUM.bodyMax)} tekens.`);
  if (!topicId && (!title || title.length > FAMILY_FORUM.titleMax)) throw new GameError(`Geef een titel van maximaal ${FAMILY_FORUM.titleMax} tekens.`);
  return runPlayerAction(ctx, { playerId, key, action: "family:post" }, async (tx, _player, now) => {
    const { family } = await mine(tx, playerId);
    if (topicId) {
      const topic = /^[0-9a-f-]{36}$/i.test(topicId) ? await tx.familyPost.findFirst({ where: { id: topicId, familyId: family.id, topicId: null } }) : null;
      if (!topic) throw new GameError("Dit onderwerp bestaat niet meer.");
    }
    await tx.familyPost.create({ data: { familyId: family.id, authorId: playerId, topicId: topicId || null, title: topicId ? "" : title, body, createdAt: now } });
    return good(topicId ? "Reactie geplaatst." : "Onderwerp geplaatst.");
  });
}

/** Periodieke taak: energie, inkomsten en uurloon. Zonder energie gebeurt er niets. */
export async function familyHour(tx: Tx, _roundAt: Date, now: Date) {
  const members = await tx.familyMember.findMany({ select: { playerId: true } });
  // Zelfde volgorde als spelersacties: eerst spelers, dan families.
  if (members.length > 0) await lockPlayers(tx, members.map((m) => m.playerId));
  const ids = (await tx.family.findMany({ where: { endedAt: null }, select: { id: true } })).map((f) => f.id);
  for (const family of (await lockFamilies(tx, ids)).values()) {
    if (family.endedAt) continue;
    const need = energyPerHour(family);
    if (family.energy < need) {
      await tx.family.update({ where: { id: family.id }, data: { lastHour: "Te weinig energie: geen inkomsten en geen uurloon." } });
      continue;
    }
    const income = incomePerHour(family);
    if (income > 0n) {
      await post(tx, now, "FAMILIE_INKOMSTEN", [
        { account: { system: "BRON_FAMILIE" }, amount: -income },
        { account: { familyId: family.id }, amount: income },
      ]);
    }
    const players = (await tx.familyMember.findMany({ where: { familyId: family.id }, include: { player: true } })).map((m) => m.player);
    const wage = wagePerMember(family.shares, family.wagePerShare, players.length);
    const total = wage * BigInt(players.length);
    const paid = total > 0n && (await bankOf(tx, family.id)) >= total;
    if (paid) await post(tx, now, "UURLOON", [{ account: { familyId: family.id }, amount: -total }, ...players.flatMap((p) => toMember(p, wage))], family.name);
    const lastHour = `${formatMoney(income)} verdiend. ${paid ? `${formatMoney(wage)} loon per lid.` : total > 0n ? "Te weinig geld voor het uurloon." : "Geen uurloon ingesteld."}`;
    await tx.family.update({ where: { id: family.id }, data: { energy: { decrement: need }, lastHour } });
  }
}

export const membershipOf = (playerId: string) => db.familyMember.findUnique({ where: { playerId }, include: { family: { include: { account: true } } } });
