/**
 * Solo-versie in de browser. Regels, kansen en teksten komen uit src/config en src/game,
 * dus gelijk aan het echte spel. Hier is geen server: valsspelen kan, samen spelen niet.
 */
import { SCENES, carArt, itemArt, type Scene } from "@/art";
import {
  ATTACK, BOTS, BOUNTY, CAR_THEFT, CARS, COOLDOWNS, COUNTRIES, CRIME, CRIMES, DEFENSES, DETECTIVE, FACTORY, GOODS, GUARDS, HOMES, JAIL, KIDNAPS, MURDER, PIMP, PLANES,
  PLAYER_TYPES, POLICE, PROTECTION, RANGE, RANKS, SHOP, SMUGGLE, START, TOOLS, WEAPONS, type CooldownAction,
} from "@/config/balance";
import { SITE } from "@/config/site";
import { bestTool, carModel, repairPrice, rollTheft, sellPrice, theftChanceBp } from "@/game/cars";
import {
  attackChanceBp, bountyCost, bulletsNeeded, divideEstate, healPrice, homeOf, lootOf, murderPointsFor, policeChanceBp, protectionSeconds, rankAllowsMurder, weaponPower, weaponPrice, woundedHealth,
} from "@/game/combat";
import { crimeChanceBp, crimesOf, rollCrime, type CrimeKind } from "@/game/crime";
import { formatChance, formatDateTime, formatDuration, formatMoney, formatNumber } from "@/game/format";
import { breakoutChanceBp, breakoutExperience, breakoutRank, buyoutPrice } from "@/game/jail";
import { parseAmount } from "@/game/money";
import { between, betweenMoney, chance, secureRng as rng, type Rng } from "@/game/random";
import { rankProgress } from "@/game/ranks";
import { bestPlane, pimpIncome, pimpLimit, pimpPerAction, roomFor, travelSeconds } from "@/game/trade";

type Type = keyof typeof PLAYER_TYPES;
interface Stat { attempts: number; successes: number; jailed: number; loot: bigint }
interface Car { id: number; model: string; damage: number; country: string }
interface P {
  name: string; type: Type; bot: boolean; cash: bigint; bank: bigint; points: number; jail: number; why: string; stats: Record<string, Stat>;
  country: string; cd: Partial<Record<CooldownAction, number>>; items: Record<string, number>; cars: Car[];
  pimp: { street: number; windows: number; at: number }; breakout: { bp: number; at: number }; smuggleHour: number;
  health: number; power: number; bullets: number; murderBp: number; murderPoints: number; deaths: number; home: string; guards: number;
  protectedUntil: number; newcomerUntil: number; hiddenUntil: number; heir: string;
}
interface Bounty { id: number; placer: string; target: string; amount: bigint; anonymous: boolean; known: boolean }
interface Detective { target: string; ends: number; found: number }
interface State {
  v: 1;
  players: P[]; // [0] ben jij
  street: { at: number; name: string; crime: string; result: "Gelukt" | "Gepakt" | "Mislukt" }[];
  book: { at: number; what: string; bank: boolean; amount: bigint; balance: bigint }[];
  /** Alles wat ooit is ontstaan min alles wat is verdwenen. Moet gelijk zijn aan alle saldo's samen. */
  created: bigint;
  prices: { hour: number; list: Record<string, number> };
  nextCar: number;
  /** Kogels per land, en de laatste ronde van 5 minuten. */
  factory: { round: number; stock: Record<string, number> };
  police: { round: number; killed: Record<string, number> };
  bounties: Bounty[];
  detectives: Detective[];
  fights: { at: number; text: string; mine: boolean }[];
  owner: { on: boolean; noWait: boolean; always: boolean; used: boolean };
  tick: number;
}

const KEY = "nachthaven-solo";
const TICK = 15_000;
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fighter = (newcomerUntil: number) => ({
  health: 100, power: 0, bullets: 0, murderBp: 0, murderPoints: 0, deaths: 0, home: "geen", guards: 0, protectedUntil: 0, newcomerUntil, hiddenUntil: 0, heir: "",
});
const pack = (s: State) => JSON.stringify(s, (_, v) => (typeof v === "bigint" ? `${v}n` : v));
const unpack = (text: string): State => {
  const s = JSON.parse(text, (_, v) => (typeof v === "string" && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v));
  if (s?.v !== 1 || !s.players?.[0]?.name || typeof s.players[0].cash !== "bigint") throw new Error("Ongeldig");
  // Opgeslagen spellen uit fase 1 krijgen de nieuwe velden erbij.
  s.prices ??= { hour: 0, list: {} };
  s.nextCar ??= 1;
  s.owner ??= { on: false, noWait: false, always: false, used: false };
  s.factory ??= { round: 0, stock: {} };
  s.police ??= { round: 0, killed: {} };
  s.bounties ??= [];
  s.detectives ??= [];
  s.fights ??= [];
  for (const p of s.players) {
    if (p.health === undefined) Object.assign(p, fighter(p.bot ? 0 : Date.now() + PROTECTION.newcomerHours * 3_600_000));
    p.cd ??= p.ready ? { crime: p.ready } : {};
    p.country ??= START.country;
    p.items ??= {};
    p.cars ??= [];
    p.pimp ??= { street: 0, windows: 0, at: Date.now() };
    p.breakout ??= { bp: 0, at: 0 };
    p.smuggleHour ??= 0;
  }
  return s;
};

let state: State | null = null;
let notice: { tone: string; text: string } | null = null;
let noticeUntil = 0;
let saveFailed = false;

function load() {
  try {
    const text = localStorage.getItem(KEY);
    state = text ? unpack(text) : null;
  } catch {
    state = null;
  }
}
function save() {
  try {
    if (state) localStorage.setItem(KEY, pack(state));
    saveFailed = false;
  } catch {
    saveFailed = true;
  }
}

// --- Regels ----------------------------------------------------------------

type Result = [tone: "goed" | "slecht" | "mist", text: string];
const no = (text: string): Result => ["slecht", text];
const POOR = "Je hebt niet genoeg contant geld.";

const newPlayer = (name: string, type: Type, bot: boolean, at: number): P => ({
  name, type, bot, cash: START.cash, bank: 0n, points: 0, jail: 0, why: "", stats: {},
  country: START.country, cd: {}, items: {}, cars: [], pimp: { street: 0, windows: 0, at }, breakout: { bp: 0, at: 0 }, smuggleHour: 0,
  ...fighter(bot ? 0 : at + PROTECTION.newcomerHours * 3_600_000),
});
const statOf = (p: P, id: string) => (p.stats[id] ??= { attempts: 0, successes: 0, jailed: 0, loot: 0n });
const owned = (p: P) => (id: string) => p.items[id] ?? 0;
const give = (p: P, id: string, n: number) => void (p.items[id] = (p.items[id] ?? 0) + n);
/** Owner mode: jouw pogingen lukken altijd. De rest van de worp blijft toeval. */
const luck = (s: State, p: P): Rng => {
  let first = !p.bot && s.owner.always;
  return (max) => (first ? ((first = false), 0) : rng(max));
};

function book(s: State, p: P, at: number, what: string, bank: boolean, amount: bigint) {
  if (bank) p.bank += amount;
  else p.cash += amount;
  if (p.bot) return;
  s.book.unshift({ at, what, bank, amount, balance: bank ? p.bank : p.cash });
  s.book.length = Math.min(s.book.length, 30);
}
/** Contant geld dat ontstaat (plus) of verdwijnt (min). */
function cash(s: State, p: P, at: number, what: string, amount: bigint) {
  s.created += amount;
  book(s, p, at, what, false, amount);
}
function blocked(s: State, p: P, at: number, action?: CooldownAction): Result | null {
  if (p.jail > at) return no(`Je zit in de gevangenis, nog ${formatDuration((p.jail - at) / 1_000)}.`);
  const ready = action ? (p.cd[action] ?? 0) : 0;
  if (ready > at && !(s.owner.noWait && !p.bot)) return no(`Wacht nog ${formatDuration((ready - at) / 1_000)}.`);
  return null;
}
const wait = (s: State, p: P, at: number, action: CooldownAction, seconds: number = COOLDOWNS[action].seconds) => {
  if (!(s.owner.noWait && !p.bot)) p.cd[action] = at + seconds * 1_000;
};
function rise(p: P, points: number): string {
  const before = rankProgress(p.points).index;
  p.points += points;
  const after = rankProgress(p.points);
  return after.index > before ? ` Je bent nu ${after.name}.` : "";
}
function street(s: State, p: P, at: number, what: string, result: State["street"][number]["result"]) {
  s.street.unshift({ at, name: p.name, crime: what, result });
  s.street.length = Math.min(s.street.length, 12);
}
function lockUp(p: P, at: number, why: string, seconds: number) {
  p.jail = at + seconds * 1_000;
  p.why = why;
}

function crime(s: State, p: P, at: number, kind: CrimeKind, id: string): Result {
  const c = crimesOf(kind).find((x) => x.id === id);
  const stop = blocked(s, p, at, kind);
  if (!c || stop) return stop ?? no("Maak een keuze.");
  const stat = statOf(p, id);
  const o = rollCrime(c, stat, luck(s, p));
  const what = kind === "kidnap" ? `Gijzeling: ${c.name}` : c.name;
  wait(s, p, at, kind);
  stat.attempts++;
  street(s, p, at, what, o.success ? "Gelukt" : o.jailSeconds ? "Gepakt" : "Mislukt");
  if (o.success) {
    stat.successes++;
    stat.loot += o.reward;
    cash(s, p, at, what, o.reward);
    return ["goed", `Gelukt. Je pakt ${formatMoney(o.reward)} contant.${rise(p, o.rankPoints)}`];
  }
  if (o.jailSeconds) {
    stat.jailed++;
    lockUp(p, at, what, o.jailSeconds);
    return no(`Mislukt en gepakt. Je zit ${formatDuration(o.jailSeconds)} in de gevangenis.`);
  }
  return ["mist", "Mislukt, maar je komt weg. Je kans is wel iets gegroeid."];
}

function steal(s: State, p: P, at: number): Result {
  const tool = bestTool(owned(p));
  const stop = blocked(s, p, at, "stealCar");
  if (stop) return stop;
  if (!tool) return no("Je hebt gereedschap nodig. Koop eerst een schroevendraaier.");
  if (p.cars.length >= CAR_THEFT.garageSize) return no("Je garage is vol. Verkoop eerst een auto.");
  const stat = statOf(p, "auto");
  const o = rollTheft(theftChanceBp(stat, tool.bonusBp), luck(s, p));
  wait(s, p, at, "stealCar");
  stat.attempts++;
  street(s, p, at, "Auto stelen", o.success ? "Gelukt" : o.jailSeconds ? "Gepakt" : "Mislukt");
  if (o.success) {
    stat.successes++;
    p.cars.unshift({ id: s.nextCar++, model: o.model.id, damage: o.damage, country: p.country });
    return ["goed", `Gelukt. Een ${o.model.name} met ${o.damage}% schade staat in je garage.${rise(p, CAR_THEFT.rankPoints)}`];
  }
  if (o.toolBreaks) give(p, tool.id, -1);
  const broke = o.toolBreaks ? ` Je ${tool.name.toLowerCase()} is kapot.` : "";
  if (!o.jailSeconds) return ["mist", `Het alarm ging af. Je bent weggekomen.${broke}`];
  stat.jailed++;
  lockUp(p, at, "Auto stelen", o.jailSeconds);
  return no(`Mislukt en gepakt. Je zit ${formatDuration(o.jailSeconds)} in de gevangenis.${broke}`);
}

function buy(s: State, p: P, at: number, id: string, count = 1): Result {
  const plane = PLANES.find((x) => x.id === id);
  const model = carModel(id);
  const weapon = WEAPONS.find((x) => x.id === id);
  const gear = weapon ?? DEFENSES.find((x) => x.id === id);
  const item = model ?? plane ?? gear ?? TOOLS.find((x) => x.id === id);
  const stop = blocked(s, p, at);
  if (!item || stop) return stop ?? no("Dit is niet te koop.");
  const amount = plane || model ? 1 : count;
  if (!Number.isInteger(amount) || amount < 1 || amount > SHOP.maxPerPurchase) return no(`Kies een aantal van 1 tot en met ${formatNumber(SHOP.maxPerPurchase)}.`);
  if (plane && owned(p)(id)) return no("Dit vliegtuig heb je al.");
  if (model && p.cars.length >= CAR_THEFT.garageSize) return no("Je garage is vol. Verkoop eerst een auto.");
  const label = amount === 1 ? item.name : `${formatNumber(amount)}x ${item.name}`;
  const price = (weapon ? weaponPrice(item.price, p.type) : item.price) * BigInt(amount);
  if (p.cash < price) return no(POOR);
  cash(s, p, at, label, -price);
  if (model) p.cars.unshift({ id: s.nextCar++, model: id, damage: 0, country: p.country });
  else give(p, id, amount);
  const power = (weapon ? weaponPower(weapon.power, p.type) : (gear?.power ?? 0)) * amount;
  p.power += power;
  return ["goed", `${label} gekocht voor ${formatMoney(price)}.${power ? ` Je power stijgt met ${formatNumber(power)}.` : ""}`];
}

function handleCar(s: State, p: P, at: number, id: number, what: "sell" | "repair"): Result {
  const car = p.cars.find((c) => c.id === id);
  const model = car && carModel(car.model);
  const stop = blocked(s, p, at);
  if (!car || !model || stop) return stop ?? no("Deze auto heb je niet meer.");
  if (car.country !== p.country) return no(`Deze auto staat in ${car.country}. Reis daar eerst heen.`);
  if (what === "sell") {
    const price = sellPrice(model.price, car.damage);
    p.cars = p.cars.filter((c) => c !== car);
    cash(s, p, at, `${model.name} verkocht`, price);
    return ["goed", `${model.name} verkocht voor ${formatMoney(price)}.`];
  }
  const cost = repairPrice(model.price, car.damage);
  if (!car.damage) return no("Deze auto heeft geen schade.");
  if (p.cash < cost) return no("Je hebt niet genoeg contant geld.");
  cash(s, p, at, `${model.name} gerepareerd`, -cost);
  car.damage = 0;
  return ["goed", `${model.name} gerepareerd voor ${formatMoney(cost)}.`];
}

function help(s: State, p: P, at: number, name: string, how: "breakout" | "buyout"): Result {
  const target = s.players.find((x) => x.name === name);
  const stop = blocked(s, p, at);
  if (!target || target === p || stop) return stop ?? no("Kies een andere speler.");
  if (target.jail <= at) return no(`${name} is al vrij.`);
  if (how === "buyout") {
    const price = buyoutPrice((target.jail - at) / 1_000);
    if (p.cash < price) return no("Je hebt niet genoeg contant geld.");
    cash(s, p, at, `${name} uitgekocht`, -price);
    target.jail = 0;
    return ["goed", `Je koopt ${name} vrij voor ${formatMoney(price)}.`];
  }
  const exp = breakoutExperience(p.breakout.bp, p.breakout.at || null, at);
  const success = chance(luck(s, p), breakoutChanceBp(exp));
  p.breakout = { bp: exp + (success ? JAIL.gainPerSuccessBp : JAIL.gainPerFailureBp), at };
  street(s, p, at, `Uitbraak van ${name}`, success ? "Gelukt" : "Gepakt");
  if (success) {
    target.jail = 0;
    return ["goed", `Gelukt. ${name} is vrij.${rise(p, JAIL.rankPoints)}`];
  }
  const seconds = between(rng, CRIME.jailSeconds.min, CRIME.jailSeconds.max);
  lockUp(p, at, "Uitbraak", seconds);
  return no(`Mislukt. Je zit nu zelf ${formatDuration(seconds)} vast.`);
}

function travel(s: State, p: P, at: number, country: string): Result {
  const stop = blocked(s, p, at, "travel") ?? inHiding(p, at);
  if (stop) return stop;
  if (!(COUNTRIES as readonly string[]).includes(country) || p.country === country) return no("Kies een ander land.");
  const seconds = travelSeconds(owned(p));
  wait(s, p, at, "travel", seconds);
  p.country = country;
  return ["goed", `Je bent nu in ${country}.`];
}

const HOUR = 3_600_000;
function priceOf(s: State, at: number, country: string, good: string): bigint {
  const hour = Math.floor(at / HOUR);
  if (s.prices.hour !== hour) {
    s.prices = { hour, list: Object.fromEntries(COUNTRIES.flatMap((c) => GOODS.map((g) => [`${c}/${g.id}`, between(rng, g.min, g.max)]))) };
  }
  return BigInt(s.prices.list[`${country}/${good}`]!);
}

function smuggle(s: State, p: P, at: number, id: string, amount: number, what: "buy" | "sell"): Result {
  const good = GOODS.find((g) => g.id === id);
  const stop = blocked(s, p, at);
  if (!good || stop) return stop ?? no("Maak een keuze.");
  if (!Number.isInteger(amount) || amount < 1) return no("Vul een aantal in, hoger dan nul.");
  const total = priceOf(s, at, p.country, id) * BigInt(amount);
  const label = `${amount} ${good.name}`;
  if (what === "buy") {
    const room = roomFor(good.kind, p.points, owned(p));
    if (amount > room) return no(`Je kunt nog ${room} ${good.kind === "drink" ? "drank" : "drugs"} meenemen.`);
    if (p.cash < total) return no("Je hebt niet genoeg contant geld.");
    cash(s, p, at, `${label} gekocht`, -total);
    give(p, id, amount);
    return ["goed", `${label} gekocht voor ${formatMoney(total)}.`];
  }
  if (owned(p)(id) < amount) return no("Zoveel heb je er niet.");
  give(p, id, -amount);
  cash(s, p, at, `${label} verkocht`, total);
  const hour = Math.floor(at / HOUR);
  const counts = p.smuggleHour < hour;
  if (counts) p.smuggleHour = hour;
  return ["goed", `${label} verkocht voor ${formatMoney(total)}.${counts ? ` Dit telt dit uur mee voor je rang.${rise(p, SMUGGLE.rankPointsPerHour)}` : ""}`];
}

function settle(s: State, p: P, at: number): bigint {
  const { income, cost, settledAt } = pimpIncome(p.pimp.street, p.pimp.windows, p.pimp.at, at);
  p.pimp.at = p.pimp.street + p.pimp.windows ? settledAt : at;
  if (income > cost) cash(s, p, at, "Pimpen", income - cost);
  return income - cost;
}
const paid = (net: bigint) => (net > 0n ? ` Je ontvangt ${formatMoney(net)}.` : "");

function pimp(s: State, p: P, at: number): Result {
  const stop = blocked(s, p, at, "pimp");
  const room = pimpLimit(p.points) - p.pimp.street - p.pimp.windows;
  if (stop || room <= 0) return stop ?? no("Je zit aan het maximum voor je rang.");
  const net = settle(s, p, at);
  const stat = statOf(p, "pimpen");
  const found = Math.min(room, between(rng, 1, pimpPerAction(stat.attempts++)));
  wait(s, p, at, "pimp");
  p.pimp.street += found;
  return ["goed", `${found} ${found === 1 ? "persoon werkt" : "personen werken"} nu ook voor jou.${paid(net)}${rise(p, PIMP.rankPoints)}`];
}

// --- Strijd ----------------------------------------------------------------

const inHiding = (p: P, at: number): Result | null => (p.hiddenUntil > at ? no(`Je bent ondergedoken, nog ${formatDuration((p.hiddenUntil - at) / 1_000)}. Kom eerst tevoorschijn.`) : null);
const byName = (s: State, name: string) => s.players.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
function fight(s: State, at: number, text: string, mine: boolean) {
  s.fights.unshift({ at, text, mine });
  s.fights.length = Math.min(s.fights.length, 20);
}

function attack(s: State, p: P, at: number, name: string): Result {
  const t = byName(s, name);
  const stop = blocked(s, p, at) ?? inHiding(p, at);
  if (!t || t === p || stop) return stop ?? no("Kies een andere speler.");
  if (t.power >= p.power) return no(`${t.name} staat niet onder je op de powerlijst.`);
  if (t.newcomerUntil > at) return no(`${t.name} is nog beschermd als nieuwkomer.`);
  if (t.protectedUntil > at) return no(`${t.name} heeft bescherming.`);
  if (t.hiddenUntil > at) return no(`${t.name} is ondergedoken.`);
  const early = blocked(s, p, at, "attack");
  if (early) return early;
  wait(s, p, at, "attack");
  p.newcomerUntil = 0;
  if (!chance(luck(s, p), attackChanceBp(p.power, t.power))) {
    const damage = between(rng, ATTACK.failDamage.min, ATTACK.failDamage.max);
    p.health = Math.max(1, p.health - damage);
    fight(s, at, `${p.name} viel ${t.name} aan, zonder succes`, !p.bot || !t.bot);
    return no(`${t.name} slaat je aanval af. Je verliest ${damage}% gezondheid.`);
  }
  const loot = lootOf(t.cash, between(rng, ATTACK.lootBp.min, ATTACK.lootBp.max));
  if (loot > 0n) {
    book(s, t, at, `Attack door ${p.name}`, false, -loot);
    book(s, p, at, `Attack op ${t.name}`, false, loot);
  }
  t.protectedUntil = at + protectionSeconds(0) * 1_000;
  fight(s, at, `${p.name} beroofde ${t.name}${!p.bot || !t.bot ? ` van ${formatMoney(loot)}` : ""}`, !p.bot || !t.bot);
  return ["goed", `${loot > 0n ? `Gelukt. Je steelt ${formatMoney(loot)} van ${t.name}.` : `Gelukt, maar ${t.name} had geen contant geld.`}${rise(p, ATTACK.rankPoints)}`];
}

function die(s: State, killer: P, t: P, at: number): bigint {
  const heir = t.heir ? byName(s, t.heir) : undefined;
  const share = divideEstate(t.cash, t.bank, !!heir);
  if (t.cash > 0n) book(s, t, at, `Vermoord door ${killer.name}`, false, -t.cash);
  if (t.bank > 0n) book(s, t, at, `Vermoord door ${killer.name}`, true, -t.bank);
  if (heir && share.heir > 0n) book(s, heir, at, `Testament van ${t.name}`, true, share.heir);
  if (share.killer > 0n) book(s, killer, at, `Moord op ${t.name}`, false, share.killer);
  s.created -= share.lost;
  const { pimpen } = t.stats;
  t.stats = pimpen ? { pimpen } : {};
  Object.assign(t, {
    points: 0, health: 100, bullets: 0, murderBp: 0, breakout: { bp: 0, at: 0 }, home: "geen", guards: 0, country: COUNTRIES[0], deaths: t.deaths + 1,
    cars: [], items: {}, cd: {}, jail: 0, protectedUntil: 0, hiddenUntil: 0, newcomerUntil: at + PROTECTION.afterDeathHours * HOUR,
  } satisfies Partial<P>);
  return share.killer;
}

function murder(s: State, p: P, at: number, name: string, bullets: number): Result {
  const t = byName(s, name);
  const stop = blocked(s, p, at) ?? inHiding(p, at);
  if (!t || t === p || stop) return stop ?? no("Deze speler bestaat niet.");
  if (!Number.isInteger(bullets) || bullets < 1) return no("Vul een aantal kogels in, hoger dan nul.");
  if (!rankAllowsMurder(p.points, t.points)) return no(`${t.name} staat twee of meer rangen boven je.`);
  if (t.newcomerUntil > at) return no(`${t.name} is nog beschermd als nieuwkomer.`);
  if (t.hiddenUntil > at || t.country !== p.country) return no(`Je kunt ${t.name} hier niet vinden.`);
  const early = blocked(s, p, at, "shoot");
  if (early) return early;
  if (p.bullets < bullets) return no(`Je hebt maar ${formatNumber(p.bullets)} kogels.`);
  wait(s, p, at, "shoot");
  p.bullets -= bullets;
  p.newcomerUntil = 0;
  const mine = !p.bot || !t.bot;
  const needed = bulletsNeeded({ rankPoints: t.points, home: t.home, guards: t.guards, health: t.health }, p.murderBp);
  if (bullets < needed) {
    t.health = woundedHealth(t.health, bullets, needed);
    fight(s, at, `${p.name} schoot op ${t.name}. ${t.name} leeft nog`, mine);
    return no(`Niet genoeg kogels. ${t.name} leeft nog en heeft ${t.health}% gezondheid.`);
  }
  p.murderPoints += murderPointsFor(t.points);
  const loot = die(s, p, t, at);
  const open = s.bounties.filter((b) => b.target === t.name);
  const bounty = open.reduce((n, b) => n + b.amount, 0n);
  s.bounties = s.bounties.filter((b) => b.target !== t.name);
  if (bounty > 0n) cash(s, p, at, `Premie voor ${t.name}`, bounty);
  fight(s, at, `${p.name} vermoordde ${t.name}`, mine);
  return ["goed", `${t.name} is dood. Je krijgt ${formatMoney(loot)}.${bounty > 0n ? ` Premie: ${formatMoney(bounty)}.` : ""}${rise(p, MURDER.rankPoints)}`];
}

/** Betaalt contant aan een put, of geeft een melding. */
function pay(s: State, p: P, at: number, what: string, cost: bigint): Result | null {
  const stop = blocked(s, p, at);
  if (stop || p.cash < cost) return stop ?? no(POOR);
  cash(s, p, at, what, -cost);
  return null;
}

function hireDetective(s: State, p: P, at: number, name: string, hours: number): Result {
  const t = byName(s, name);
  if (!t || t === p) return no("Deze speler bestaat niet.");
  if (!DETECTIVE.hours.some((h) => h === hours)) return no("Kies 1 tot 4 uur.");
  const stop = pay(s, p, at, "Detective", DETECTIVE.pricePerHour * BigInt(hours));
  if (stop) return stop;
  const search = between(rng, DETECTIVE.searchMinutes.min, DETECTIVE.searchMinutes.max) * 60_000;
  s.detectives.unshift({ target: t.name, ends: at + hours * HOUR, found: search <= hours * HOUR ? at + search : 0 });
  s.detectives.length = Math.min(s.detectives.length, 10);
  return ["goed", `De detective zoekt ${hours} uur naar ${t.name}. Vindt hij hem, dan volgt hij hem ${DETECTIVE.followHours} uur.`];
}

function buyBullets(s: State, p: P, at: number, amount: number): Result {
  if (!Number.isInteger(amount) || amount < 1) return no("Vul een aantal in, hoger dan nul.");
  if ((s.factory.stock[p.country] ?? 0) < amount) return no("Zoveel kogels liggen er niet in de fabriek.");
  const stop = pay(s, p, at, `${amount} kogels`, FACTORY.price * BigInt(amount));
  if (stop) return stop;
  s.factory.stock[p.country]! -= amount;
  p.bullets += amount;
  return ["goed", `${formatNumber(amount)} kogels gekocht.`];
}

function practice(s: State, p: P, at: number): Result {
  if (p.murderBp >= MURDER.maxExperienceBp) return no("Je moordervaring is al maximaal.");
  if (p.bullets < RANGE.bullets) return no(`Je hebt ${RANGE.bullets} kogels nodig.`);
  const stop = blocked(s, p, at, "range") ?? pay(s, p, at, "Schietbaan", RANGE.price);
  if (stop) return stop;
  wait(s, p, at, "range");
  p.bullets -= RANGE.bullets;
  p.murderBp = Math.min(MURDER.maxExperienceBp, p.murderBp + RANGE.gainBp);
  return ["goed", `Raak. Je moordervaring is nu ${p.murderBp / 100}%.`];
}

const policeLeft = (s: State, at: number, country: string) => {
  const round = Math.floor(at / (POLICE.roundSeconds * 1_000));
  if (s.police.round !== round) s.police = { round, killed: {} };
  return POLICE.agents - (s.police.killed[country] ?? 0);
};
function shootPolice(s: State, p: P, at: number): Result {
  const stop = blocked(s, p, at) ?? inHiding(p, at);
  if (stop) return stop;
  if (p.health < POLICE.minHealth) return no("Je bent te zwaar gewond. Ga eerst naar het ziekenhuis.");
  if (p.bullets < POLICE.bullets) return no(`Je hebt ${POLICE.bullets} kogels nodig.`);
  if (policeLeft(s, at, p.country) < 1) return no("Er zijn hier geen agenten meer. Elke 15 minuten komen er nieuwe.");
  p.bullets -= POLICE.bullets;
  if (!chance(luck(s, p), policeChanceBp(p.murderBp))) {
    const damage = between(rng, POLICE.damage.min, POLICE.damage.max);
    p.health = Math.max(1, p.health - damage);
    return no(`De agent schiet terug. Je verliest ${damage}% gezondheid.`);
  }
  s.police.killed[p.country] = (s.police.killed[p.country] ?? 0) + 1;
  const reward = betweenMoney(rng, POLICE.reward.min, POLICE.reward.max);
  cash(s, p, at, "Politie", reward);
  return ["goed", `Raak. Je krijgt ${formatMoney(reward)}.${rise(p, POLICE.rankPoints)}`];
}

function heal(s: State, p: P, at: number): Result {
  const cost = healPrice(p.health);
  if (cost === 0n) return no("Je bent al helemaal gezond.");
  const stop = pay(s, p, at, "Ziekenhuis", cost);
  if (stop) return stop;
  p.health = 100;
  return ["goed", `Je bent weer 100% gezond. Dat kost ${formatMoney(cost)}.`];
}

function placeBounty(s: State, p: P, at: number, name: string, amount: bigint | null, anonymous: boolean): Result {
  const t = byName(s, name);
  if (!t || t === p) return no("Deze speler bestaat niet.");
  if (!amount || amount < BOUNTY.min) return no(`Een premie is minimaal ${formatMoney(BOUNTY.min)}.`);
  if (s.bounties.some((b) => b.placer === p.name && b.target === t.name)) return no(`Je hebt al een premie op ${t.name}.`);
  const stop = pay(s, p, at, `Premie op ${t.name}`, bountyCost(amount, anonymous));
  if (stop) return stop;
  s.bounties.push({ id: s.nextCar++, placer: p.name, target: t.name, amount, anonymous, known: !p.bot });
  return ["goed", `Premie van ${formatMoney(amount)} op ${t.name} geplaatst.`];
}

/** Zaken die alleen jij doet: bescherming, woning, lijfwachten, premies afkopen. */
function safety(s: State, p: P, at: number, action: string, id: string): Result {
  const bounty = s.bounties.find((b) => b.id === Number(id));
  switch (action) {
    case "heal":
      return heal(s, p, at);
    case "protect": {
      const stop = p.protectedUntil > at ? no("Je hebt al bescherming.") : pay(s, p, at, "Bescherming", PROTECTION.price);
      if (stop) return stop;
      p.protectedUntil = at + protectionSeconds(0) * 1_000;
      return ["goed", `Je bent ${formatDuration(protectionSeconds(0))} beschermd tegen Attack.`];
    }
    case "hide": {
      const hours = PROTECTION.hideHours.find((h) => String(h) === id);
      if (!hours) return no("Kies hoe lang je wilt onderduiken.");
      const stop = inHiding(p, at) ?? blocked(s, p, at, "hide") ?? pay(s, p, at, "Onderduiken", PROTECTION.hidePricePerHour * BigInt(hours));
      if (stop) return stop;
      wait(s, p, at, "hide", hours * 3_600 + COOLDOWNS.hide.seconds);
      p.hiddenUntil = at + hours * HOUR;
      return ["goed", `Je bent ${hours} uur ondergedoken.`];
    }
    case "comeOut":
      p.hiddenUntil = 0;
      return ["mist", "Je bent weer tevoorschijn gekomen."];
    case "home": {
      const home = HOMES.find((h) => h.id === id);
      if (!home || home.factorBp <= homeOf(p.home).factorBp) return no("Je woont al even veilig of veiliger.");
      const stop = pay(s, p, at, home.name, home.price);
      if (stop) return stop;
      p.home = home.id;
      return ["goed", `Je woont nu hier: ${home.name}.`];
    }
    case "guard": {
      const stop = p.guards >= GUARDS.max ? no(`Je hebt al ${GUARDS.max} lijfwachten.`) : pay(s, p, at, "Lijfwacht", GUARDS.price);
      if (stop) return stop;
      p.guards++;
      return ["goed", `Je hebt nu ${p.guards} ${p.guards === 1 ? "lijfwacht" : "lijfwachten"}.`];
    }
    case "buyOff": {
      if (!bounty || bounty.target !== p.name) return no("Deze premie bestaat niet meer.");
      const cost = bounty.amount * BOUNTY.buyOffTimes;
      const stop = pay(s, p, at, "Premie afgekocht", cost);
      if (stop) return stop;
      s.bounties = s.bounties.filter((b) => b !== bounty);
      s.created += bounty.amount;
      byName(s, bounty.placer)!.bank += bounty.amount;
      return ["goed", `Premie afgekocht voor ${formatMoney(cost)}.`];
    }
    default: {
      if (!bounty || bounty.known || !bounty.anonymous) return no("Deze premie bestaat niet meer.");
      const stop = pay(s, p, at, "Plaatser achterhaald", bounty.amount * BOUNTY.revealTimes);
      if (stop) return stop;
      bounty.known = true;
      return ["goed", `De premie is geplaatst door ${bounty.placer}.`];
    }
  }
}

/** Dezelfde extra handelingen als de bots op de server. */
function botExtra(s: State, b: P, at: number) {
  switch (rng(10)) {
    case 0: return crime(s, b, at, "kidnap", KIDNAPS[rng(KIDNAPS.length)]!.id);
    case 1:
      if (!bestTool(owned(b))) buy(s, b, at, TOOLS[0].id);
      return steal(s, b, at);
    case 2: {
      const car = b.cars.find((c) => c.country === b.country);
      return car && handleCar(s, b, at, car.id, "sell");
    }
    case 3:
      pimp(s, b, at);
      return settle(s, b, at);
    case 4: {
      const inside = s.players.filter((p) => p !== b && p.jail > at);
      return inside.length && help(s, b, at, inside[rng(inside.length)]!.name, "breakout");
    }
    case 5: {
      const best = [...WEAPONS, ...DEFENSES].filter((w) => w.price * 2n <= b.cash).sort((x, y) => y.power - x.power)[0];
      if (best) buy(s, b, at, best.id);
      buyBullets(s, b, at, 20 + rng(80));
      return practice(s, b, at);
    }
    case 6:
      if (b.health < 60) heal(s, b, at);
      return shootPolice(s, b, at);
    case 7: {
      const targets = s.players.filter((p) => p.power < b.power).sort((x, y) => y.power - x.power).slice(0, 20);
      return targets.length && attack(s, b, at, targets[rng(targets.length)]!.name);
    }
    case 8: {
      // Bots vermoorden alleen elkaar.
      const rivals = s.players.filter((p) => p.bot && p !== b && p.country === b.country);
      const t = rivals[rng(Math.max(1, rivals.length))];
      if (!t) return null;
      if (rng(BOTS.murderOneIn) === 0) placeBounty(s, b, at, t.name, 10_000n, rng(2) === 0);
      const n = bulletsNeeded({ rankPoints: t.points, home: t.home, guards: t.guards, health: t.health }, b.murderBp);
      return rng(BOTS.murderOneIn) === 0 && b.bullets >= n && murder(s, b, at, t.name, n);
    }
    default: {
      for (const g of GOODS) if (owned(b)(g.id)) smuggle(s, b, at, g.id, owned(b)(g.id), "sell");
      travel(s, b, at, COUNTRIES[rng(COUNTRIES.length)]!);
      const g = GOODS[rng(GOODS.length)]!;
      const n = Math.min(roomFor(g.kind, b.points, owned(b)), Number(b.cash / priceOf(s, at, b.country, g.id)));
      return n > 0 && smuggle(s, b, at, g.id, n, "buy");
    }
  }
}

/** Speelt alle rondes van de bots tot nu, ook de gemiste. Maximaal 24 uur terug. */
function runBots(s: State, now: number) {
  s.tick = Math.max(s.tick, now - 24 * HOUR);
  const bots = s.players.filter((p) => p.bot);
  while (s.tick + TICK <= now) {
    s.tick += TICK;
    const round = Math.floor(s.tick / (5 * 60_000));
    if (s.factory.round !== round) {
      s.factory.round = round;
      for (const c of COUNTRIES) s.factory.stock[c] = Math.min(FACTORY.maxStock, (s.factory.stock[c] ?? 0) + FACTORY.perRound);
    }
    for (const b of bots) {
      if (rng(BOTS.oneIn) !== 0 || b.jail > s.tick) continue;
      if (rng(BOTS.depositOneIn) === 0 && b.cash > 1n) {
        const half = b.cash / 2n;
        b.cash -= half;
        b.bank += half;
      }
      if (rng(BOTS.transferOneIn) === 0) {
        const to = bots[rng(bots.length)]!;
        const amount = BigInt(10 + rng(200));
        if (b.bank >= amount) {
          b.bank -= amount;
          to.bank += amount;
        }
      }
      crime(s, b, s.tick, "crime", CRIMES[rng(CRIMES.length)]!.id);
      botExtra(s, b, s.tick);
    }
  }
}

function newGame(name: string, type: Type): State {
  const now = Date.now();
  const types = Object.keys(PLAYER_TYPES) as Type[];
  const me = newPlayer(name, type, false, now);
  const players = [me, ...BOTS.names.map((n) => newPlayer(n, types[rng(types.length)]!, true, now - 6 * HOUR))];
  const s: State = { v: 1, players, street: [], book: [], created: START.cash * BigInt(players.length), tick: now - 6 * HOUR,
    prices: { hour: 0, list: {} }, nextCar: 1, factory: { round: 0, stock: {} }, police: { round: 0, killed: {} }, bounties: [], detectives: [], fights: [], owner: { on: false, noWait: false, always: false, used: false } };
  s.book.push({ at: now, what: "Startgeld", bank: false, amount: START.cash, balance: START.cash });
  runBots(s, now); // de wereld draait al zes uur
  return s;
}

// --- Schermen --------------------------------------------------------------

const VIEWS = {
  hoofdkwartier: "Hoofdkwartier", misdaad: "Misdaad", autostelen: "Auto stelen", gijzelen: "Gijzelen", pimpen: "Pimpen", gevangenis: "Gevangenis",
  bank: "Bank", winkel: "Winkel", garage: "Garage", reizen: "Reizen", smokkelen: "Smokkelen",
  powerlijst: "Powerlijst", moord: "Moord", premies: "Premielijst", politie: "Politie", kogels: "Kogels", veiligheid: "Veiligheid", spelers: "Spelers", rangen: "Rangen", data: "Data", owner: "Owner mode",
} as const;
type View = keyof typeof VIEWS;
const view = (): View => {
  const h = location.hash.slice(1);
  return h in VIEWS ? (h as View) : "misdaad";
};
const timer = (until: number, done = "Klaar") => `<span data-until="${Number(until)}" data-done="${done}">${until > Date.now() ? formatDuration((until - Date.now()) / 1_000) : done}</span>`;
const panel = (title: string, body: string) => `<section class="paneel">${title ? `<h2>${title}</h2>` : ""}${body}</section>`;
const table = (head: string[], rows: string[][], right: number[] = [], mine = -1) => {
  const cls = (i: number) => (right.includes(i) ? ' class="r"' : "");
  return `<div class="scroll"><table>${head.length ? `<thead><tr>${head.map((h, i) => `<th${cls(i)}>${h}</th>`).join("")}</tr></thead>` : ""}<tbody>${rows
    .map((r, n) => `<tr${n === mine ? ' class="jij"' : ""}>${r.map((c, i) => `<td${cls(i)}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
};
const bar = (percent: number) => `<div class="balk"><i style="width:${Number(percent)}%"></i></div>`;
const title = (h: string, p = "", scene?: Scene) => `<header>${scene ? `<div class="beeld">${SCENES[scene]}</div>` : ""}<h1>${h}</h1>${p ? `<p class="mist" style="margin-top:6px">${p}</p>` : ""}</header>`;

const art = (svg: string) => `<div class="plaat">${svg}</div>`;
const play = (action: string, text: string, off = false, main = false, label = "") => `<button data-do="${esc(action)}"${main ? ' class="vol"' : ""}${label ? ` aria-label="${esc(label)}"` : ""}${off ? " disabled" : ""}>${text}</button>`;
const card = (svg: string, name: string, text: string, buttons: string) => `<li class="kaart">${art(svg)}<div><b>${name}</b><p class="mist klein">${text}</p></div>${buttons}</li>`;
const cards = (items: string[]) => `<ul class="kaarten">${items.join("")}</ul>`;
/** Wanneer mag het weer? 0 = nu. */
const until = (s: State, me: P, now: number, action?: CooldownAction) => {
  const t = Math.max(me.jail, action && !s.owner.noWait ? (me.cd[action] ?? 0) : 0);
  return t > now ? t : 0;
};

const crimePage = (s: State, me: P, now: number, kind: CrimeKind) => {
  const t = until(s, me, now, kind);
  const k = kind === "kidnap";
  return title(k ? "Gijzelen" : "Misdaad", k ? "Kies een doelwit. De opbrengst en rangvordering zijn hoger dan bij een misdaad, de kans is kleiner." : "Kies een misdaad. Je kans groeit met elke poging op dezelfde misdaad. Mislukt het, dan kun je in de gevangenis komen.", k ? "gijzelen" : "misdaad")
    + (t ? `<p class="mist">${me.jail > now ? "Je zit vast. Verder over" : "Volgende poging over"} <b style="color:var(--tekst)">${timer(t)}</b></p>` : "")
    + panel("", crimesOf(kind).map((c) => {
        const st = me.stats[c.id] ?? { attempts: 0, successes: 0 };
        const chance = crimeChanceBp(c, st);
        return `<div class="misdaad">${art(itemArt(c.id))}<div class="vul"><b>${c.name}</b><p class="mist klein">${formatMoney(c.reward.min)} tot ${formatMoney(c.reward.max)}${st.attempts ? ` · ${formatNumber(st.successes)} van ${formatNumber(st.attempts)} gelukt` : ""}</p>${bar(chance / 100)}</div><b class="kans">${formatChance(chance)}</b>${play(`${kind}:${c.id}`, k ? "Gijzelen" : "Plegen", !!t, true, `${k ? "Gijzelen" : "Plegen"}: ${c.name}`)}</div>`;
      }).join(""));
};
/** Gekozen aantallen in de winkel. Blijven staan na een aankoop. */
const quantity = new Map<string, string>();
/** Totaalprijs op de knop, en uit als het niet kan. */
function updateShop() {
  const me = state?.players[0];
  if (!me) return;
  for (const box of document.querySelectorAll<HTMLElement>(".koop")) {
    const text = box.querySelector("input")!.value.trim();
    const amount = /^\d{1,5}$/.test(text) ? BigInt(text) : 0n;
    const total = BigInt(box.dataset.price!) * amount;
    const button = box.querySelector<HTMLButtonElement>("[data-do]")!;
    button.textContent = formatMoney(total);
    button.disabled = amount < 1n || amount > BigInt(SHOP.maxPerPurchase) || total > me.cash || me.jail > Date.now();
  }
}
document.addEventListener("input", (e) => {
  const el = e.target as HTMLInputElement;
  if (!el.closest(".koop")) return;
  quantity.set(el.id.slice(2), el.value.trim());
  updateShop();
});
document.addEventListener("click", (e) => {
  const set = (e.target as HTMLElement).closest<HTMLElement>("[data-set]");
  if (!set || !state) return;
  const box = set.closest<HTMLElement>(".koop")!;
  const input = box.querySelector("input")!;
  const most = state.players[0]!.cash / BigInt(box.dataset.price!);
  input.value = set.dataset.set === "max" ? String(most > BigInt(SHOP.maxPerPurchase) ? SHOP.maxPerPurchase : most) : set.dataset.set!;
  quantity.set(input.id.slice(2), input.value);
  updateShop();
});

const namesList = (s: State) => `<datalist id="namen">${s.players.slice(1).map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist>`;
const LINKS: Partial<Record<CooldownAction, View>> = { crime: "misdaad", stealCar: "autostelen", kidnap: "gijzelen", pimp: "pimpen", travel: "reizen", attack: "powerlijst", range: "kogels", shoot: "moord", hide: "veiligheid" };
const ACTIVITIES = [...CRIMES.map((c) => ({ id: c.id as string, name: c.name as string })), ...KIDNAPS.map((k) => ({ id: k.id, name: `Gijzeling: ${k.name}` })), { id: "auto", name: "Auto stelen" }];

const cheats = play("owner:clear", "Wachttijden wissen", false, true) + play("owner:cash", "+ $100.000") + play("owner:rankup", "Rang omhoog") + play("owner:skip1", "1 uur vooruit");

const PAGES: Record<View, (s: State, me: P, now: number) => string> = {
  hoofdkwartier(s, me, now) {
    const r = rankProgress(me.points);
    const limits = RANKS[r.index]!;
    return title("Hoofdkwartier", `${esc(me.name)}, ${PLAYER_TYPES[me.type].name}`, "hoofdkwartier")
      + panel("Rang", `<div class="pad"><div class="rij"><b class="vul">${r.name}</b><span class="mist">${r.next ?? "Hoogste rang"}</span></div>${bar(r.percent)}<p class="mist klein">${r.percent}% · Meenemen: ${limits.drink} drank, ${limits.drugs} drugs</p></div>`)
      + (s.fights.length ? panel("Aanvallen", table([], s.fights.slice(0, 6).map((f) => [`<span class="mist">${formatDateTime(new Date(f.at)).slice(-5)}</span>`, `<span class="${f.mine ? "slecht" : ""}">${esc(f.text)}</span>`]))) : "")
      + panel("Op straat", table([], s.street.map((x) => [
          `<span class="mist">${formatDateTime(new Date(x.at)).slice(-5)}</span>`,
          `<b>${esc(x.name)}</b> <span class="mist">${esc(x.crime)}</span>`,
          `<span class="${x.result === "Gelukt" ? "goed" : x.result === "Gepakt" ? "slecht" : "mist"}">${esc(x.result)}</span>`,
        ]), [2]))
      + `<div class="twee">${panel("Wachttijden", table([], Object.entries(COOLDOWNS).map(([id, c]) => {
          const t = until(s, me, now, id as CooldownAction);
          return [c.name, c.phase > SITE.phase ? `<span class="mist">Komt later</span>` : t ? timer(t) : `<a class="goed" href="#${LINKS[id as CooldownAction]}">Klaar</a>`];
        }), [1]))}${panel("Pogingen", table(["Misdaad", "Gelukt", "Totaal"], ACTIVITIES.map((c) => [c.name, formatNumber(me.stats[c.id]?.successes ?? 0), formatNumber(me.stats[c.id]?.attempts ?? 0)]), [1, 2]))}</div>`;
  },
  misdaad: (s, me, now) => crimePage(s, me, now, "crime"),
  gijzelen: (s, me, now) => crimePage(s, me, now, "kidnap"),
  autostelen(s, me, now) {
    const tool = bestTool(owned(me));
    const st = me.stats.auto ?? { attempts: 0, successes: 0 };
    const t = until(s, me, now, "stealCar");
    return title("Auto stelen", "Een gestolen auto komt met schade in je garage. Daar kun je hem repareren of verkopen.", "autos")
      + panel("", tool
        ? `<div class="misdaad">${art(itemArt(tool.id))}<div class="vul"><b>${tool.name}</b><p class="mist klein">Je hebt er ${owned(me)(tool.id)}. ${formatNumber(st.successes)} van ${formatNumber(st.attempts)} pogingen gelukt.</p></div><b class="kans">${formatChance(theftChanceBp(st, tool.bonusBp))}</b>${play("steal", "Auto stelen", !!t, true)}</div>`
        : `<p class="pad">Je hebt gereedschap nodig. Koop een schroevendraaier in de <a href="#winkel">winkel</a>.</p>`)
      + (t ? `<p class="mist">Volgende poging over ${timer(t)}</p>` : "")
      + (me.cars.length ? `<p><a href="#garage">Naar je garage (${me.cars.length})</a></p>` : "");
  },
  winkel(s, me, now) {
    const many = (x: { id: string; name: string; price: bigint }, svg: string, text: string) => {
      const n = quantity.get(x.id) ?? "1";
      return card(svg, x.name, text, `<div class="koop" data-price="${x.price}"><input id="q-${x.id}" aria-label="Aantal ${x.name}" inputmode="numeric" value="${esc(n)}"><div class="snel"><button data-set="10">10</button><button data-set="100">100</button><button data-set="max">Max</button></div>${play(`buy:${x.id}`, "", false, true, `Kopen: ${x.name}`)}</div>`);
    };
    const shop = (x: { id: string; name: string; price: bigint }, svg: string, text: string, have = false) =>
      card(svg, x.name, text, play(`buy:${x.id}`, have ? "In bezit" : formatMoney(x.price), have || me.jail > now || me.cash < x.price, false, `Kopen: ${x.name}`));
    return title("Winkel", `Je betaalt contant. Wapens en verdediging verhogen je power. Je hebt nu ${formatNumber(me.power)} power.`, "aanval")
      + panel("Wapens", cards(WEAPONS.map((w) => many({ ...w, price: weaponPrice(w.price, me.type) }, itemArt(w.id), `${formatNumber(weaponPower(w.power, me.type))} power. Je hebt er ${formatNumber(owned(me)(w.id))}.`))))
      + panel("Verdediging", cards(DEFENSES.map((d) => many(d, itemArt(d.id), `${formatNumber(d.power)} power. Je hebt er ${formatNumber(owned(me)(d.id))}.`))))
      + panel("Gereedschap", cards(TOOLS.map((t) => many(t, itemArt(t.id), `${t.bonusBp ? `${formatChance(t.bonusBp)} extra kans. ` : ""}Je hebt er ${owned(me)(t.id)}.`))))
      + panel("Showroom", cards(CARS.map((c) => shop(c, carArt(c.id), "Zonder schade"))))
      + panel("Vliegtuigen", cards(PLANES.map((p) => shop(p, itemArt(p.id), `Reizen in ${p.travelSeconds / 60} min`, !!owned(me)(p.id)))));
  },
  garage(_s, me, now) {
    return title("Garage", `${me.cars.length} van ${CAR_THEFT.garageSize} plaatsen bezet. Een auto blijft in het land waar je hem kreeg.`, "garage")
      + (me.cars.length ? cards(me.cars.map((c) => {
          const m = carModel(c.model)!;
          const off = me.jail > now || c.country !== me.country;
          return card(carArt(c.model), m.name, `${Number(c.damage)}% schade · ${esc(c.country)}`, play(`sell:${c.id}`, `Verkopen ${formatMoney(sellPrice(m.price, c.damage))}`, off, true) + (c.damage ? play(`repair:${c.id}`, `Repareren ${formatMoney(repairPrice(m.price, c.damage))}`, off) : ""));
        })) : panel("", `<p class="pad mist">Je garage is leeg. <a href="#autostelen">Steel een auto</a> of koop er een in de <a href="#winkel">showroom</a>.</p>`));
  },
  reizen(s, me, now) {
    const plane = bestPlane(owned(me));
    const t = until(s, me, now, "travel");
    return title("Reizen", `Je bent in ${esc(me.country)}. Je komt direct aan en wacht daarna ${formatDuration(travelSeconds(owned(me)))} tot je volgende reis.`, "reizen")
      + panel("", `<div class="misdaad">${plane ? art(itemArt(plane.id)) : ""}<p class="vul">${plane ? plane.name : "Je hebt nog geen vliegtuig."} <a href="#winkel">Bekijk vliegtuigen</a></p>${t ? `<span class="mist">Weer op reis over ${timer(t)}</span>` : ""}</div>`)
      + `<div class="landen">${COUNTRIES.map((c) => play(`travel:${c}`, c, !!t || c === me.country)).join("")}</div>`;
  },
  smokkelen(s, me, now) {
    const room = (k: "drink" | "drugs") => roomFor(k, me.points, owned(me));
    return title("Smokkelen", `Koop goedkoop in ${esc(me.country)} en verkoop duurder in een ander land. Elk heel uur zijn er nieuwe prijzen. Je eerste verkoop per uur telt mee voor je rang.`, "smokkelen")
      + `<p class="mist">Je kunt nog <b style="color:var(--tekst)">${room("drink")} drank</b> en <b style="color:var(--tekst)">${room("drugs")} drugs</b> meenemen.</p>`
      + panel("", GOODS.map((g) => {
          const price = priceOf(s, now, me.country, g.id);
          const have = owned(me)(g.id);
          const most = Math.min(room(g.kind), Number(me.cash / price));
          const stuck = me.jail > now;
          return `<div class="misdaad">${art(itemArt(g.id))}<div class="vul"><b>${g.name}</b><p class="mist klein">${formatMoney(price)} per stuk · je hebt ${have}</p></div><input id="n-${g.id}" aria-label="Aantal ${g.name}" inputmode="numeric" value="${have || most || 1}" class="aantal">${play(`good+:${g.id}`, "Kopen", stuck || most < 1, true, `Kopen: ${g.name}`)}${play(`good-:${g.id}`, "Verkopen", stuck || !have, false, `Verkopen: ${g.name}`)}</div>`;
        }).join(""))
      + panel("Prijzen dit uur", table(["Land", ...GOODS.map((g) => g.name)], COUNTRIES.map((c) => [c, ...GOODS.map((g) => formatMoney(priceOf(s, now, c, g.id)))]), [1, 2, 3, 4, 5, 6], COUNTRIES.findIndex((c) => c === me.country)));
  },
  pimpen(s, me, now) {
    const { income, cost } = pimpIncome(me.pimp.street, me.pimp.windows, me.pimp.at, now);
    const total = me.pimp.street + me.pimp.windows;
    const limit = pimpLimit(me.points);
    const t = until(s, me, now, "pimp");
    return title("Pimpen", `Alle personen zijn volwassen. Je krijgt inkomen per heel uur. Na ${PIMP.maxHours} uur loopt het niet verder op.`)
      + panel("", table([], [
          ["Op straat", `${formatNumber(me.pimp.street)}, ${formatMoney(PIMP.streetIncome)} per uur`],
          ["Achter het raam", `${formatNumber(me.pimp.windows)}, ${formatMoney(PIMP.windowIncome - PIMP.windowCost)} per uur na kosten`],
          ["Totaal", `${formatNumber(total)} van ${formatNumber(limit)} voor jouw rang`],
          ["Klaar om op te halen", formatMoney(income - cost)],
        ], [1]) + `<div class="pad rij">${play("pimp", "Pimpen", !!t || total >= limit, true)}${play("collect", "Inkomen ophalen", me.jail > now || !income)}${t ? `<span class="mist">Weer over ${timer(t)}</span>` : ""}</div>`)
      + panel("Verdelen", `<form class="pad" id="ramen"><label>Aantal achter het raam<input id="raam" inputmode="numeric" value="${me.pimp.windows}"><span class="mist klein">Van de ${formatNumber(total)} personen.</span></label><button${total ? "" : " disabled"}>Opslaan</button></form>`);
  },
  bank(s, me, now) {
    const off = me.jail > now ? " disabled" : "";
    return title("Bank", off ? "Je zit in de gevangenis. De bank is dicht tot je vrij bent." : "Bij een Attack verlies je alleen contant geld. Ga je dood, dan ben je ook je bankgeld kwijt.", "bank")
      + `<div class="twee">${panel("Storten of opnemen", `<form class="pad" id="eigen"><label>Bedrag<input id="bedrag" inputmode="numeric" autocomplete="off" required value="${me.cash > 0n ? me.cash : ""}"></label><div class="rij"><button class="vol vul" value="in"${off}>Storten</button><button class="vul" value="uit"${off}>Opnemen</button></div></form>`)}${panel("Overmaken aan een speler", `<form class="pad" id="over"><label>Speler<input id="aan" list="namen" autocomplete="off" required></label>${namesList(s)}<label>Bedrag<input id="overbedrag" inputmode="numeric" autocomplete="off" required></label><button class="vol"${off}>Overmaken</button></form>`)}</div>`
      + panel("Laatste mutaties", table(["Wanneer", "Wat", "Rekening", "Bedrag", "Saldo"], s.book.map((b) => [formatDateTime(new Date(b.at)), esc(b.what), b.bank ? "Bank" : "Contant", `<span class="${b.amount > 0n ? "goed" : ""}">${formatMoney(b.amount)}</span>`, formatMoney(b.balance)]), [3, 4]));
  },
  powerlijst(s, me, now) {
    const all = [...s.players].sort((a, b) => b.power - a.power || (a === me ? -1 : b === me ? 1 : 0));
    const t = until(s, me, now, "attack");
    const state = (p: P) => (p.newcomerUntil > now ? "Nieuwkomer" : p.protectedUntil > now ? "Beschermd" : p.hiddenUntil > now ? "Ondergedoken" : "");
    return title("Powerlijst", `Je staat op plaats ${all.indexOf(me) + 1}. Met Attack steel je contant geld van spelers onder je. Meer power koop je in de <a href="#winkel">winkel</a>.`, "aanval")
      + (t ? `<p class="mist">Volgende Attack over ${timer(t)}</p>` : "")
      + panel("", table(["Speler", "Rang", "Power", ""], all.map((p) => [esc(p.name), rankProgress(p.points).name, formatNumber(p.power),
          p === me || p.power >= me.power ? "" : state(p) ? `<span class="mist">${state(p)}</span>` : play(`attack:${p.name}`, `Attack ${formatChance(attackChanceBp(me.power, p.power))}`, !!t, true, `Attack: ${p.name}`)]), [2, 3], all.indexOf(me)));
  },
  moord(s, me, now) {
    const t = until(s, me, now, "shoot");
    const reports = s.detectives.map((d) => {
      const follow = d.found + DETECTIVE.followHours * HOUR;
      const target = byName(s, d.target);
      const found = d.found > 0 && d.found <= now;
      const text = found ? (follow > now ? (target && target.hiddenUntil <= now ? `Is nu in ${target.country}` : "Spoor kwijt, waarschijnlijk ondergedoken") : "Volgt niet meer") : d.ends > now ? "Zoekt nog" : "Niet gevonden";
      const end = found ? follow : d.ends;
      return [esc(d.target), esc(text), end > now ? timer(end) : ""];
    });
    return title("Moord", "Je moet in hetzelfde land zijn als je doelwit. Rang, woning en lijfwachten van het doelwit bepalen hoeveel kogels je nodig hebt. Moordervaring verlaagt dat aantal.", "moord")
      + namesList(s)
      + `<div class="twee">${panel("Schieten", `<form class="pad" id="schiet"><label>Doelwit<input id="doelwit" list="namen" autocomplete="off" required></label><label>Kogels<input id="aantalkogels" inputmode="numeric" autocomplete="off" required><span class="mist klein">Je hebt er ${formatNumber(me.bullets)}. Ze zijn altijd weg, ook als het er te weinig zijn.</span></label><p class="mist klein">Moordervaring ${me.murderBp / 100}%. Je bent in ${esc(me.country)}.</p><button class="vol"${t ? " disabled" : ""}>${t ? timer(t) : "Schieten"}</button></form>`)}${panel("Detective huren", `<form class="pad" id="detective"><label>Wie zoek je?<input id="gezocht" list="namen" autocomplete="off" required></label><label>Hoe lang<select id="uren">${DETECTIVE.hours.map((h) => `<option value="${h}">${h} uur, ${formatMoney(DETECTIVE.pricePerHour * BigInt(h))}</option>`).join("")}</select></label><p class="mist klein">Hoe langer hij zoekt, hoe groter de kans. Na vondst volgt hij het doelwit ${DETECTIVE.followHours} uur.</p><button class="vol">Huren</button></form>`)}</div>`
      + (reports.length ? panel("Detectives", table([], reports, [2])) : "");
  },
  premies(s, me) {
    const list = [...s.bounties].sort((a, b) => Number(b.amount - a.amount));
    return title("Premielijst", "Wie het doelwit vermoordt, krijgt de premie. Een premie op jezelf koop je af voor 2x het bedrag.", "premies")
      + namesList(s)
      + panel("Open premies", list.length ? table(["Doelwit", "Premie", "Geplaatst door", ""], list.map((b) => {
          const mine = b.target === me.name;
          const known = !b.anonymous || b.known;
          return [mine ? "Jij" : esc(b.target), formatMoney(b.amount), known ? esc(b.placer) : "Anoniem", `<div class="knoppen">${mine ? play(`buyOff:${b.id}`, `Afkopen ${formatMoney(b.amount * BOUNTY.buyOffTimes)}`, false, true) : ""}${known ? "" : play(`reveal:${b.id}`, `Wie? ${formatMoney(b.amount * BOUNTY.revealTimes)}`)}</div>`];
        }), [1, 3]) : `<p class="pad mist">Er staan nu geen premies open.</p>`)
      + panel("Premie plaatsen", `<form class="pad" id="premie"><label>Doelwit<input id="premiedoel" list="namen" autocomplete="off" required></label><label>Bedrag<input id="premiebedrag" inputmode="numeric" autocomplete="off" required><span class="mist klein">Minimaal ${formatMoney(BOUNTY.min)}, contant.</span></label><label class="rij"><input type="checkbox" id="anoniem"><span>Anoniem, 25% extra. Anderen kunnen je naam kopen voor 3x de premie.</span></label><button class="vol">Plaatsen</button></form>`);
  },
  politie(s, me, now) {
    const left = policeLeft(s, now, me.country);
    const next = (s.police.round + 1) * POLICE.roundSeconds * 1_000;
    const hurt = me.health < POLICE.minHealth;
    return title("Politie", `Elke 15 minuten komen er ${POLICE.agents} nieuwe agenten per land. Mis je, dan verlies je gezondheid.`, "politie")
      + panel("", `<div class="misdaad"><div class="vul"><b>Nog ${left} ${left === 1 ? "agent" : "agenten"} in ${esc(me.country)}</b><p class="mist klein">Nieuwe over ${timer(next)}. Kost ${POLICE.bullets} kogels, je hebt er ${formatNumber(me.bullets)}. Levert ${formatMoney(POLICE.reward.min)} tot ${formatMoney(POLICE.reward.max)} op.</p></div><b class="kans">${formatChance(policeChanceBp(me.murderBp))}</b>${play("police", "Schieten", left < 1 || hurt || me.jail > now || me.bullets < POLICE.bullets, true)}</div>`)
      + (hurt ? `<p class="slecht">Je bent te zwaar gewond. <a href="#veiligheid">Naar het ziekenhuis</a></p>` : "");
  },
  kogels(s, me, now) {
    const stock = s.factory.stock[me.country] ?? 0;
    const most = Math.min(stock, Number(me.cash / FACTORY.price));
    const t = until(s, me, now, "range");
    return title("Kogels", `Je hebt ${formatNumber(me.bullets)} kogels.`, "kogels")
      + `<div class="twee">${panel(`Kogelfabriek in ${esc(me.country)}`, `<form class="pad" id="kogelkoop">${art(itemArt("kogels"))}<p class="mist klein">Op voorraad: ${formatNumber(stock)}. ${formatMoney(FACTORY.price)} per kogel. Elke 5 minuten komen er ${FACTORY.perRound} bij.</p><label>Aantal<input id="koopkogels" inputmode="numeric" required value="${Math.min(most, 100) || ""}"></label><button class="vol"${most < 1 ? " disabled" : ""}>Kopen</button></form>`)}${panel("Schietbaan", `<div class="pad" style="display:grid;gap:14px"><p>Moordervaring: <b>${me.murderBp / 100}%</b></p><p class="mist klein">Eén keer oefenen kost ${RANGE.bullets} kogels en ${formatMoney(RANGE.price)}, en geeft ${RANGE.gainBp / 100} procentpunt ervaring. Bij 100% heb je de helft van de kogels nodig.</p>${play("range", t ? timer(t) : "Oefenen", !!t || me.bullets < RANGE.bullets || me.cash < RANGE.price || me.murderBp >= MURDER.maxExperienceBp, true)}</div>`)}</div>`;
  },
  veiligheid(s, me, now) {
    const off = me.jail > now;
    const box = (name: string, body: string) => panel(name, `<div class="pad" style="display:grid;gap:14px">${body}</div>`);
    const hideWait = until(s, me, now, "hide");
    return title("Veiligheid", me.newcomerUntil > now ? `Als nieuwkomer ben je nog ${timer(me.newcomerUntil, "even")} beschermd. Dat vervalt zodra je zelf aanvalt.` : "Bescherm jezelf tegen Attack en moord.", "veiligheid")
      + `<div class="twee">${box("Ziekenhuis", `<p>Je gezondheid is <b>${me.health}%</b>.</p>${play("heal", me.health === 100 ? "Je bent gezond" : `Genezen voor ${formatMoney(healPrice(me.health))}`, off || me.health === 100, true)}`)}${box("Bescherming tegen Attack", `<p>${me.protectedUntil > now ? `Nog ${timer(me.protectedUntil, "even")} beschermd.` : `Duurt ${formatDuration(protectionSeconds(0))}. Stopt geen moord.`}</p>${play("protect", `Kopen voor ${formatMoney(PROTECTION.price)}`, off || me.protectedUntil > now, true)}`)}${box("Onderduiken", me.hiddenUntil > now
          ? `<p>Je bent nog ${timer(me.hiddenUntil, "even")} ondergedoken. Je kunt zelf niet aanvallen, schieten of reizen.</p>${play("comeOut", "Tevoorschijn komen")}`
          : `<p>Niemand kan je aanvallen of neerschieten. Je kunt zelf ook niet aanvallen, schieten of reizen.</p>${hideWait ? `<p class="mist">Weer mogelijk over ${timer(hideWait)}</p>` : ""}<div class="knoppen links">${PROTECTION.hideHours.map((h) => play(`hide:${h}`, `${h} uur, ${formatMoney(PROTECTION.hidePricePerHour * BigInt(h))}`, !!hideWait)).join("")}</div>`)}${panel("Testament", `<form class="pad" id="testament">${namesList(s)}<label>Begunstigde<input id="erfgenaam" list="namen" autocomplete="off" value="${esc(me.heir)}"><span class="mist klein">Krijgt 15% van je bankgeld als je doodgaat. Leeg = niemand.</span></label><button>Opslaan</button></form>`)}</div>`
      + panel("Woning en lijfwachten", cards([
          ...HOMES.filter((h) => h.price > 0n).map((h) => card(itemArt(h.id), h.name, `${(h.factorBp / 10_000).toLocaleString("nl-NL")}x zoveel kogels nodig`, play(`home:${h.id}`, h.id === me.home ? "Je woont hier" : formatMoney(h.price), off || h.factorBp <= homeOf(me.home).factorBp || me.cash < h.price))),
          card(itemArt("lijfwacht"), "Lijfwacht", `Je hebt er ${me.guards} van ${GUARDS.max}. Elk +${GUARDS.factorBp / 100}% kogels nodig.`, play("guard", formatMoney(GUARDS.price), off || me.guards >= GUARDS.max || me.cash < GUARDS.price)),
        ]));
  },
  gevangenis(s, me, now) {
    const exp = breakoutExperience(me.breakout.bp, me.breakout.at || null, now);
    const inside = s.players.filter((p) => p.jail > now).sort((a, b) => b.jail - a.jail);
    return title("Gevangenis", me.jail > now ? `Je zit vast voor: ${esc(me.why)}. Nog ${timer(me.jail, "even")}.` : `Help een ander eruit. Je kans is ${formatChance(breakoutChanceBp(exp))}, je hebt uitbreekrang ${breakoutRank(exp)} van 7. Mislukt het, dan zit je zelf vast.`, "gevangenis")
      + panel("Wie zit er vast", inside.length ? table(["Speler", "Reden", "Vrij over", ""], inside.map((p) => [esc(p.name), esc(p.why), timer(p.jail, "Vrij"), p === me || me.jail > now ? "" : `<div class="knoppen">${play(`breakout:${p.name}`, "Uitbreken", false, true)}${play(`buyout:${p.name}`, formatMoney(buyoutPrice((p.jail - now) / 1_000)), false, false, `Uitkopen: ${p.name}`)}</div>`]), [2, 3]) : `<p class="pad mist">De cellen zijn leeg.</p>`);
  },
  spelers(s, me) {
    const all = [...s.players].sort((a, b) => b.points - a.points);
    return title("Spelers", "Op volgorde van rang. Iedereen behalve jij is een computerspeler.", "spelers")
      + panel("", table(["", "Speler", "Rang", "Vermogen"], all.map((p, i) => [String(i + 1), `${esc(p.name)}${p === me ? " (jij)" : ""}`, rankProgress(p.points).name, formatMoney(p.cash + p.bank)]), [3], all.indexOf(me)));
  },
  rangen(_s, me) {
    const mine = rankProgress(me.points).index;
    return title("Rangen", "Je stijgt door misdaden, auto's stelen, gijzelen, smokkelen, pimpen, uitbreken en strijd.", "rangen")
      + panel("", table(["Rang", "Drank", "Drugs", "Eerpunten per week", "Moordpunten"], RANKS.map((r) => [r.name, `${r.drink}`, `${r.drugs}`, `${r.honorPerWeek}`, `${r.murderPoints}`]), [1, 2, 3, 4], mine));
  },
  data(s, me) {
    const sum = (group: P[]) => ACTIVITIES.map((c) => {
      const t = { attempts: 0, successes: 0, jailed: 0, loot: 0n };
      for (const p of group) {
        const x = p.stats[c.id];
        if (x) t.attempts += x.attempts, t.successes += x.successes, t.jailed += x.jailed, t.loot += x.loot;
      }
      const share = (n: number) => (t.attempts ? formatChance(Math.round((n * 1_000) / t.attempts) * 10) : "-");
      return [c.name, formatNumber(t.attempts), share(t.successes), share(t.jailed), formatMoney(t.loot), t.attempts ? formatMoney(t.loot / BigInt(t.attempts)) : "-"];
    });
    const supply = s.players.reduce((n, p) => n + p.cash + p.bank, 0n);
    const head = ["Misdaad", "Pogingen", "Gelukt", "Gepakt", "Buit", "Per poging"];
    return title("Data", `Voor het afstellen van de balans. Startkans tot maximaal ${formatChance(CRIME.maxChanceBp)}.`)
      + panel(`Computerspelers (${BOTS.names.length})`, table(head, sum(s.players.slice(1)), [1, 2, 3, 4, 5]))
      + panel(s.owner.used ? "Jij (owner mode gebruikt, dus niet zuiver)" : "Jij", table(head, sum([me]), [1, 2, 3, 4, 5]))
      + panel("Geld in omloop", table([], [["Ontstaan min verdwenen", formatMoney(s.created)], ["Saldo's van alle spelers", formatMoney(supply)], ["Onverklaard", formatMoney(supply - s.created)]], [1]))
      + panel("Voortgang meenemen of wissen", `<form class="pad" id="code"><p class="mist klein">Kopieer deze code om je spel te bewaren of op een ander apparaat verder te spelen. Plak hem daar en kies Laden.</p><label>Spelcode<textarea id="spelcode" rows="3" spellcheck="false">${btoa(pack(s))}</textarea></label><div class="rij"><button class="vul" value="kopie">Kopiëren</button><button class="vul" value="laad">Laden</button><button class="vul slecht" value="wis">Wissen</button></div></form>`);
  },
  owner(s, me) {
    const check = (id: string, on: boolean, name: string, text: string) => `<label class="keus"><input type="checkbox" data-owner="${id}"${on ? " checked" : ""}><span><b>${name}</b><br><span class="mist klein">${text}</span></span></label>`;
    const options = (list: readonly string[], now: string) => list.map((x) => `<option${x === now ? " selected" : ""}>${x}</option>`).join("");
    return title("Owner mode", "Testhulpmiddelen. Ze gelden alleen voor jou, niet voor de bots.")
      + panel("Schakelaars", `<div class="pad" style="display:grid;gap:10px">${check("on", s.owner.on, "Cheatbalk tonen", "Snelknoppen onderaan elk scherm.")}${check("noWait", s.owner.noWait, "Geen wachttijden", "Je kunt alles direct opnieuw doen.")}${check("always", s.owner.always, "Altijd succes", "Misdaden, gijzelen, stelen, uitbreken, Attack en politie schieten lukken altijd.")}</div>`)
      + panel("Direct", `<div class="pad knoppen links">${cheats}${play("owner:items", "Alle spullen")}${play("owner:health", "Gezondheid 100%")}${play("owner:hurt", "Gezondheid 20%")}${play("owner:bullets", "10.000 kogels")}${play("owner:power", "5.000 power")}${play("owner:vulnerable", "Bescherming weg")}${play("owner:empty", "Contant op nul")}${play("owner:skip24", "24 uur vooruit")}</div>`)
      + panel("Instellen", `<div class="pad drie"><form id="o-geld"><label>Contant geld erbij<input id="ogeld" inputmode="numeric" value="1.000.000"></label><button>Geld geven</button></form><form id="o-rang"><label>Rang<select id="orang">${options(RANKS.map((r) => r.name), rankProgress(me.points).name)}</select></label><button>Rang zetten</button></form><form id="o-land"><label>Land<select id="oland">${options(COUNTRIES, me.country)}</select></label><button>Verplaatsen</button></form></div>`);
  },
};

function draw() {
  const s = state;
  $("#start").hidden = !!s;
  $("#spel").hidden = !s;
  if (!s) return;
  const now = Date.now();
  const me = s.players[0]!;
  const v = view();
  const rank = rankProgress(me.points);
  $("#menu nav").innerHTML = Object.entries(VIEWS).map(([id, n]) => `<a href="#${id}"${id === v ? ' aria-current="page"' : ""}>${n}</a>`).join("");
  const active = $("#menu nav [aria-current]");
  $("#menu nav").scrollLeft = active.offsetLeft - 60;
  $("#cheats").hidden = !s.owner.on;
  $("#cheats").innerHTML = s.owner.on ? cheats : "";
  const items: [string, string, boolean?][] = [
    ["Contant", formatMoney(me.cash), true], ["Bank", formatMoney(me.bank), true], ["Rang", `${rank.name} <span class="mist">${rank.percent}%</span>`, true],
    ["Gezondheid", `${Number(me.health)}%`], ["Power", formatNumber(me.power)], ["Kogels", formatNumber(me.bullets)], ["Land", esc(me.country)], ["Misdaad", timer(until(s, me, now, "crime")), true],
  ];
  if (me.jail > now) items.push(["Gevangenis", `<span class="slecht">${timer(me.jail, "Vrij")}</span>`, true]);
  $("#status").innerHTML = items.map(([k, val, w]) => `<div${w ? ' class="w"' : ""}><dt>${k}</dt><dd>${val}</dd></div>`).join("");
  $("main").innerHTML = (saveFailed ? `<p class="melding slecht">Je browser bewaart niets. Kopieer je spelcode bij Data voordat je sluit.</p>` : "")
    + PAGES[v](s, me, now);
  $("#toast").classList.toggle("laag", !s.owner.on);
  $("#toast").innerHTML = notice ? `<p class="melding ${notice.tone}" role="status">${esc(notice.text)}</p>` : "";
  updateShop();
}

/** Voert een handeling uit op de laatste stand, bewaart en tekent opnieuw. */
function act(work: (s: State, me: P, now: number) => Result) {
  if (!state) return;
  const [tone, text] = work(state, state.players[0]!, Date.now());
  notice = { tone, text };
  noticeUntil = Date.now() + 6_000;
  save();
  draw();
}

/** Schuift de wereld vooruit: alles wat gepland staat komt dichterbij en de bots spelen door. */
function skip(s: State, now: number, hours: number) {
  const ms = hours * HOUR;
  for (const p of s.players) {
    for (const k of Object.keys(p.cd) as CooldownAction[]) p.cd[k]! -= ms;
    p.jail -= ms;
    p.pimp.at -= ms;
    p.breakout.at &&= p.breakout.at - ms;
    p.smuggleHour -= hours;
    p.protectedUntil -= ms;
    p.newcomerUntil -= ms;
    p.hiddenUntil -= ms;
  }
  for (const x of [...s.street, ...s.book, ...s.fights]) x.at -= ms;
  for (const d of s.detectives) {
    d.ends -= ms;
    if (d.found) d.found -= ms;
  }
  s.factory.round = s.police.round = 0;
  s.prices.hour = 0;
  s.tick -= ms;
  runBots(s, now);
  s.prices.hour = 0;
}

function ownerTool(s: State, me: P, now: number, tool: string): Result {
  s.owner.used = true;
  switch (tool) {
    case "clear":
      me.cd = {};
      me.jail = 0;
      return ["goed", "Alle wachttijden zijn gewist en je bent vrij."];
    case "cash":
      cash(s, me, now, "Owner mode", 100_000n);
      return ["goed", "$100.000 contant erbij."];
    case "empty":
      if (me.cash > 0n) cash(s, me, now, "Owner mode", -me.cash);
      return ["goed", "Je contante geld staat op nul."];
    case "rankup": {
      const next = RANKS[rankProgress(me.points).index + 1];
      if (!next) return no("Je hebt al de hoogste rang.");
      me.points = next.points;
      return ["goed", `Je bent nu ${next.name}.`];
    }
    case "items":
      for (const { id } of [...TOOLS, ...PLANES]) if (!owned(me)(id)) give(me, id, 1);
      return ["goed", "Je hebt al het gereedschap en alle vliegtuigen."];
    case "health":
    case "hurt":
      me.health = tool === "hurt" ? 20 : 100;
      return ["goed", `Je gezondheid is ${me.health}%.`];
    case "bullets":
      me.bullets += 10_000;
      return ["goed", "10.000 kogels erbij."];
    case "power":
      me.power += 5_000;
      return ["goed", "5.000 power erbij."];
    case "vulnerable":
      me.newcomerUntil = me.protectedUntil = me.hiddenUntil = 0;
      return ["goed", "Al je bescherming is weg."];
    case "skip1":
    case "skip24":
      skip(s, now, tool === "skip1" ? 1 : 24);
      return ["goed", `${tool === "skip1" ? "1 uur" : "24 uur"} vooruit. De bots hebben doorgespeeld.`];
    default:
      return no("Onbekend hulpmiddel.");
  }
}

document.addEventListener("click", (e) => {
  const what = (e.target as HTMLElement).closest<HTMLElement>("[data-do]")?.dataset.do;
  if (!what) return;
  const [action = "", id = ""] = what.split(":");
  const amount = () => Number($<HTMLInputElement>(`#n-${id}`).value.trim());
  act((s, me, now) => {
    switch (action) {
      case "crime":
      case "kidnap": return crime(s, me, now, action, id);
      case "steal": return steal(s, me, now);
      case "buy": return buy(s, me, now, id, quantity.has(id) ? Number(quantity.get(id)) : 1);
      case "sell":
      case "repair": return handleCar(s, me, now, Number(id), action);
      case "breakout":
      case "buyout": return help(s, me, now, id, action);
      case "travel": return travel(s, me, now, id);
      case "good+": return smuggle(s, me, now, id, amount(), "buy");
      case "good-": return smuggle(s, me, now, id, amount(), "sell");
      case "pimp": return pimp(s, me, now);
      case "collect": {
        const stop = blocked(s, me, now);
        if (stop) return stop;
        const net = settle(s, me, now);
        return net > 0n ? ["goed", `${formatMoney(net)} opgehaald.`] : no("Er is nog geen heel uur voorbij.");
      }
      case "attack": return attack(s, me, now, id);
      case "range": return practice(s, me, now);
      case "police": return shootPolice(s, me, now);
      case "heal": case "protect": case "hide": case "comeOut": case "home": case "guard": case "buyOff": case "reveal": return safety(s, me, now, action, id);
      case "owner": return ownerTool(s, me, now, id);
      default: return no("Onbekende actie.");
    }
  });
});

document.addEventListener("change", (e) => {
  const box = e.target as HTMLInputElement;
  const id = box.dataset.owner as "on" | "noWait" | "always" | undefined;
  if (!id) return;
  act((s) => {
    s.owner[id] = box.checked;
    if (id !== "on" && box.checked) s.owner.used = true;
    return ["mist", box.checked ? "Aangezet." : "Uitgezet."];
  });
});

let wipeArmed = false;
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const choice = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
  const value = (q: string) => $<HTMLInputElement>(q).value;

  if (form.id === "nieuw") {
    const name = value("#naam").trim();
    const taken = BOTS.names.some((n) => n.toLowerCase() === name.toLowerCase());
    const bad = !/^[A-Za-z0-9_-]{3,20}$/.test(name) ? "Gebruik 3 tot 20 letters, cijfers, - of _." : taken ? "Deze naam is al bezet." : "";
    $("#startfout").hidden = !bad;
    $("#startfout").textContent = bad;
    if (bad) return;
    state = newGame(name, $<HTMLInputElement>("[name=type]:checked").value as Type);
    notice = { tone: "goed", text: `Welkom, ${name}. Kies je eerste misdaad.` };
    noticeUntil = Date.now() + 8_000;
    location.hash = "misdaad";
    save();
    draw();
    scrollTo(0, 0);
  }
  if (form.id === "eigen") {
    const amount = parseAmount(value("#bedrag"));
    act((s, me, now) => {
      const stuck = blocked(s, me, now);
      if (stuck) return stuck;
      if (!amount) return ["slecht", "Vul een heel bedrag in, hoger dan nul."];
      const deposit = choice !== "uit";
      if (amount > (deposit ? me.cash : me.bank)) return ["slecht", deposit ? "Je hebt niet genoeg contant geld." : "Er staat niet genoeg op je bank."];
      book(s, me, now, deposit ? "Storting" : "Opname", !deposit, -amount);
      book(s, me, now, deposit ? "Storting" : "Opname", deposit, amount);
      return ["goed", `${formatMoney(amount)} ${deposit ? "gestort" : "opgenomen"}.`];
    });
  }
  if (form.id === "over") {
    const amount = parseAmount(value("#overbedrag"));
    const to = value("#aan").trim().toLowerCase();
    act((s, me, now) => {
      const target = s.players.find((p) => p.name.toLowerCase() === to);
      const stuck = blocked(s, me, now);
      if (stuck) return stuck;
      if (!target) return ["slecht", "Deze speler bestaat niet."];
      if (target === me) return ["slecht", "Je kunt niet naar jezelf overmaken."];
      if (!amount) return ["slecht", "Vul een heel bedrag in, hoger dan nul."];
      if (amount > me.bank) return ["slecht", "Er staat niet genoeg op je bank."];
      book(s, me, now, `Naar ${target.name}`, true, -amount);
      target.bank += amount;
      return ["goed", `${formatMoney(amount)} overgemaakt naar ${target.name}.`];
    });
  }
  const whole = (q: string) => (/^\s*[\d.]+\s*$/.test(value(q)) ? Number(value(q).replaceAll(".", "")) : NaN);
  if (form.id === "schiet") act((s, me, now) => murder(s, me, now, value("#doelwit"), whole("#aantalkogels")));
  if (form.id === "detective") act((s, me, now) => hireDetective(s, me, now, value("#gezocht"), Number(value("#uren"))));
  if (form.id === "kogelkoop") act((s, me, now) => buyBullets(s, me, now, whole("#koopkogels")));
  if (form.id === "premie") act((s, me, now) => placeBounty(s, me, now, value("#premiedoel"), parseAmount(value("#premiebedrag")), $<HTMLInputElement>("#anoniem").checked));
  if (form.id === "testament") {
    act((s, me) => {
      const name = value("#erfgenaam").trim();
      const heir = name ? byName(s, name) : undefined;
      if (name && (!heir || heir === me)) return no("Deze speler bestaat niet.");
      me.heir = heir?.name ?? "";
      return ["goed", heir ? `${heir.name} staat in je testament.` : "Je testament is leeg."];
    });
  }
  if (form.id === "ramen") {
    const n = Number(value("#raam").trim());
    act((s, me, now) => {
      const stop = blocked(s, me, now);
      const total = me.pimp.street + me.pimp.windows;
      if (stop) return stop;
      if (!Number.isInteger(n) || n < 0 || n > total) return no(`Kies een aantal van 0 tot en met ${total}.`);
      const net = settle(s, me, now);
      me.pimp.windows = n;
      me.pimp.street = total - n;
      return ["goed", `${n} achter het raam, ${total - n} op straat.${paid(net)}`];
    });
  }
  if (form.id.startsWith("o-")) {
    act((s, me, now) => {
      s.owner.used = true;
      if (form.id === "o-geld") {
        const amount = parseAmount(value("#ogeld"));
        if (!amount) return no("Vul een heel bedrag in, hoger dan nul.");
        cash(s, me, now, "Owner mode", amount);
        return ["goed", `${formatMoney(amount)} contant erbij.`];
      }
      if (form.id === "o-land") {
        me.country = value("#oland");
        return ["goed", `Je bent nu in ${me.country}.`];
      }
      const rank = RANKS.find((r) => r.name === value("#orang"))!;
      me.points = rank.points;
      return ["goed", `Je bent nu ${rank.name}.`];
    });
  }
  if (form.id === "code") {
    const area = $<HTMLTextAreaElement>("#spelcode");
    const tell = (tone: string, text: string) => {
      notice = { tone, text };
      noticeUntil = Date.now() + 10_000;
      draw();
    };
    if (choice === "kopie") {
      area.select();
      navigator.clipboard.writeText(area.value).then(() => tell("goed", "Spelcode gekopieerd."), () => tell("mist", "Kopiëren mag hier niet. Selecteer de code en kopieer hem zelf."));
    } else if (choice === "laad") {
      try {
        state = unpack(atob(area.value.trim()));
        runBots(state, Date.now());
        save();
        tell("goed", "Spel geladen.");
      } catch {
        tell("slecht", "Deze code klopt niet. Er is niets veranderd.");
      }
    } else if (!wipeArmed) {
      wipeArmed = true;
      setTimeout(() => (wipeArmed = false), 10_000);
      tell("slecht", "Weet je het zeker? Kies binnen 10 seconden nog een keer Wissen. Dit kun je niet ongedaan maken.");
    } else {
      wipeArmed = false;
      state = null;
      notice = null;
      try {
        localStorage.removeItem(KEY);
      } catch {}
      draw();
    }
  }
});

addEventListener("hashchange", () => {
  notice = null;
  draw();
  scrollTo(0, 0);
});
// Tweede tabblad: neem de nieuwste stand over.
addEventListener("storage", (e) => {
  if (e.key === KEY) load(), draw();
});

setInterval(() => {
  if (!state) return;
  const now = Date.now();
  let redraw = false;
  if (notice && now > noticeUntil) {
    notice = null;
    $("#toast").innerHTML = "";
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-until]")) {
    const left = (Number(el.dataset.until) - now) / 1_000;
    const text = left > 0 ? formatDuration(left) : el.dataset.done!;
    if (el.textContent !== text) {
      el.textContent = text;
      if (left <= 0) redraw = true;
    }
  }
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? "");
  if (state.tick + TICK <= now && !document.hidden) {
    runBots(state, now);
    save();
    if (["hoofdkwartier", "gevangenis", "spelers"].includes(view())) redraw = true;
  }
  if (redraw && !typing && !["bank", "data", "owner", "smokkelen", "moord", "premies", "veiligheid"].includes(view())) draw();
}, 500);

$("#intro").textContent = `Je begint als ${RANKS[0].name} met ${formatMoney(START.cash)} op zak. Pleeg misdaden, zet je geld veilig en werk je op tot ${RANKS.at(-1)!.name}.`;
$("#types").innerHTML = `<legend style="font-weight:500;margin-bottom:6px">Kies je type</legend>` + Object.entries(PLAYER_TYPES).map(([id, t], i) => `<label class="keus"><input type="radio" name="type" value="${id}"${i ? "" : " checked"}><span><b>${t.name}</b><br><span class="mist klein">${t.description}</span></span></label>`).join("");
load();
if (state) runBots(state, Date.now()), save();
draw();
