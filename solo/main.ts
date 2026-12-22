/**
 * Solo-versie in de browser. Regels, kansen en teksten komen uit src/config en src/game,
 * dus gelijk aan het echte spel. Hier is geen server: valsspelen kan, samen spelen niet.
 */
import { SCENES, carArt, itemArt, type Scene } from "@/art";
import { BOTS, CAR_THEFT, CARS, COOLDOWNS, COUNTRIES, CRIME, CRIMES, GOODS, JAIL, KIDNAPS, PIMP, PLANES, PLAYER_TYPES, RANKS, SMUGGLE, START, TOOLS, type CooldownAction } from "@/config/balance";
import { SITE } from "@/config/site";
import { bestTool, carModel, repairPrice, rollTheft, sellPrice, theftChanceBp } from "@/game/cars";
import { crimeChanceBp, crimesOf, rollCrime, type CrimeKind } from "@/game/crime";
import { formatChance, formatDateTime, formatDuration, formatMoney, formatNumber } from "@/game/format";
import { breakoutChanceBp, breakoutExperience, breakoutRank, buyoutPrice } from "@/game/jail";
import { parseAmount } from "@/game/money";
import { between, chance, secureRng as rng, type Rng } from "@/game/random";
import { rankProgress } from "@/game/ranks";
import { bestPlane, pimpIncome, pimpLimit, pimpPerAction, roomFor, travelSeconds } from "@/game/trade";

type Type = keyof typeof PLAYER_TYPES;
interface Stat { attempts: number; successes: number; jailed: number; loot: bigint }
interface Car { id: number; model: string; damage: number; country: string }
interface P {
  name: string; type: Type; bot: boolean; cash: bigint; bank: bigint; points: number; jail: number; why: string; stats: Record<string, Stat>;
  country: string; cd: Partial<Record<CooldownAction, number>>; items: Record<string, number>; cars: Car[];
  pimp: { street: number; windows: number; at: number }; breakout: { bp: number; at: number }; smuggleHour: number;
}
interface State {
  v: 1;
  players: P[]; // [0] ben jij
  street: { at: number; name: string; crime: string; result: "Gelukt" | "Gepakt" | "Mislukt" }[];
  book: { at: number; what: string; bank: boolean; amount: bigint; balance: bigint }[];
  /** Alles wat ooit is ontstaan min alles wat is verdwenen. Moet gelijk zijn aan alle saldo's samen. */
  created: bigint;
  prices: { hour: number; list: Record<string, number> };
  nextCar: number;
  owner: { on: boolean; noWait: boolean; always: boolean; used: boolean };
  tick: number;
}

const KEY = "nachthaven-solo";
const TICK = 15_000;
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pack = (s: State) => JSON.stringify(s, (_, v) => (typeof v === "bigint" ? `${v}n` : v));
const unpack = (text: string): State => {
  const s = JSON.parse(text, (_, v) => (typeof v === "string" && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v));
  if (s?.v !== 1 || !s.players?.[0]?.name || typeof s.players[0].cash !== "bigint") throw new Error("Ongeldig");
  // Opgeslagen spellen uit fase 1 krijgen de nieuwe velden erbij.
  s.prices ??= { hour: 0, list: {} };
  s.nextCar ??= 1;
  s.owner ??= { on: false, noWait: false, always: false, used: false };
  for (const p of s.players) {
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

const newPlayer = (name: string, type: Type, bot: boolean, at: number): P => ({
  name, type, bot, cash: START.cash, bank: 0n, points: 0, jail: 0, why: "", stats: {},
  country: START.country, cd: {}, items: {}, cars: [], pimp: { street: 0, windows: 0, at }, breakout: { bp: 0, at: 0 }, smuggleHour: 0,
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

function buy(s: State, p: P, at: number, id: string): Result {
  const plane = PLANES.find((x) => x.id === id);
  const model = carModel(id);
  const item = model ?? plane ?? TOOLS.find((x) => x.id === id);
  const stop = blocked(s, p, at);
  if (!item || stop) return stop ?? no("Dit is niet te koop.");
  if (plane && owned(p)(id)) return no("Dit vliegtuig heb je al.");
  if (model && p.cars.length >= CAR_THEFT.garageSize) return no("Je garage is vol. Verkoop eerst een auto.");
  if (p.cash < item.price) return no("Je hebt niet genoeg contant geld.");
  cash(s, p, at, item.name, -item.price);
  if (model) p.cars.unshift({ id: s.nextCar++, model: id, damage: 0, country: p.country });
  else give(p, id, 1);
  return ["goed", `${item.name} gekocht voor ${formatMoney(item.price)}.`];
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
  const stop = blocked(s, p, at, "travel");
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

/** Dezelfde extra handelingen als de bots op de server. */
function botExtra(s: State, b: P, at: number) {
  switch (rng(6)) {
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
    prices: { hour: 0, list: {} }, nextCar: 1, owner: { on: false, noWait: false, always: false, used: false } };
  s.book.push({ at: now, what: "Startgeld", bank: false, amount: START.cash, balance: START.cash });
  runBots(s, now); // de wereld draait al zes uur
  return s;
}

// --- Schermen --------------------------------------------------------------

const VIEWS = {
  hoofdkwartier: "Hoofdkwartier", misdaad: "Misdaad", autostelen: "Auto stelen", gijzelen: "Gijzelen", pimpen: "Pimpen", gevangenis: "Gevangenis",
  bank: "Bank", winkel: "Winkel", garage: "Garage", reizen: "Reizen", smokkelen: "Smokkelen", spelers: "Spelers", rangen: "Rangen", data: "Data", owner: "Owner mode",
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
const LINKS: Partial<Record<CooldownAction, View>> = { crime: "misdaad", stealCar: "autostelen", kidnap: "gijzelen", pimp: "pimpen", travel: "reizen" };
const ACTIVITIES = [...CRIMES.map((c) => ({ id: c.id as string, name: c.name as string })), ...KIDNAPS.map((k) => ({ id: k.id, name: `Gijzeling: ${k.name}` })), { id: "auto", name: "Auto stelen" }];

const cheats = play("owner:clear", "Wachttijden wissen", false, true) + play("owner:cash", "+ $100.000") + play("owner:rankup", "Rang omhoog") + play("owner:skip1", "1 uur vooruit");

const PAGES: Record<View, (s: State, me: P, now: number) => string> = {
  hoofdkwartier(s, me, now) {
    const r = rankProgress(me.points);
    const limits = RANKS[r.index]!;
    return title("Hoofdkwartier", `${esc(me.name)}, ${PLAYER_TYPES[me.type].name}`, "hoofdkwartier")
      + panel("Rang", `<div class="pad"><div class="rij"><b class="vul">${r.name}</b><span class="mist">${r.next ?? "Hoogste rang"}</span></div>${bar(r.percent)}<p class="mist klein">${r.percent}% · Meenemen: ${limits.drink} drank, ${limits.drugs} drugs</p></div>`)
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
    const shop = (x: { id: string; name: string; price: bigint }, svg: string, text: string, have = false) =>
      card(svg, x.name, text, play(`buy:${x.id}`, have ? "In bezit" : formatMoney(x.price), have || me.jail > now || me.cash < x.price, false, `Kopen: ${x.name}`));
    return title("Winkel", "Je betaalt contant. Wapens en verdediging komen in fase 3.", "garage")
      + panel("Gereedschap", cards(TOOLS.map((t) => shop(t, itemArt(t.id), `${t.bonusBp ? `${formatChance(t.bonusBp)} extra kans. ` : ""}Je hebt er ${owned(me)(t.id)}.`))))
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
    return title("Bank", off ? "Je zit in de gevangenis. De bank is dicht tot je vrij bent." : "Aanvallers komen in een latere versie. Dan is geld op de bank veilig en contant geld niet.", "bank")
      + `<div class="twee">${panel("Storten of opnemen", `<form class="pad" id="eigen"><label>Bedrag<input id="bedrag" inputmode="numeric" autocomplete="off" required value="${me.cash > 0n ? me.cash : ""}"></label><div class="rij"><button class="vol vul" value="in"${off}>Storten</button><button class="vul" value="uit"${off}>Opnemen</button></div></form>`)}${panel("Overmaken aan een speler", `<form class="pad" id="over"><label>Speler<input id="aan" list="namen" autocomplete="off" required></label><datalist id="namen">${s.players.slice(1).map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist><label>Bedrag<input id="overbedrag" inputmode="numeric" autocomplete="off" required></label><button class="vol"${off}>Overmaken</button></form>`)}</div>`
      + panel("Laatste mutaties", table(["Wanneer", "Wat", "Rekening", "Bedrag", "Saldo"], s.book.map((b) => [formatDateTime(new Date(b.at)), esc(b.what), b.bank ? "Bank" : "Contant", `<span class="${b.amount > 0n ? "goed" : ""}">${formatMoney(b.amount)}</span>`, formatMoney(b.balance)]), [3, 4]));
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
    return title("Rangen", "Je stijgt door misdaden, auto's stelen, gijzelen, smokkelen, pimpen en uitbreken.", "rangen")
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
      + panel("Schakelaars", `<div class="pad" style="display:grid;gap:10px">${check("on", s.owner.on, "Cheatbalk tonen", "Snelknoppen onderaan elk scherm.")}${check("noWait", s.owner.noWait, "Geen wachttijden", "Je kunt alles direct opnieuw doen.")}${check("always", s.owner.always, "Altijd succes", "Misdaden, gijzelen, stelen en uitbreken lukken altijd.")}</div>`)
      + panel("Direct", `<div class="pad knoppen links">${cheats}${play("owner:items", "Alle spullen")}${play("owner:empty", "Contant op nul")}${play("owner:skip24", "24 uur vooruit")}</div>`)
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
    ["Gezondheid", "100%"], ["Power", "0"], ["Kogels", "0"], ["Land", esc(me.country)], ["Misdaad", timer(until(s, me, now, "crime")), true],
  ];
  if (me.jail > now) items.push(["Gevangenis", `<span class="slecht">${timer(me.jail, "Vrij")}</span>`, true]);
  $("#status").innerHTML = items.map(([k, val, w]) => `<div${w ? ' class="w"' : ""}><dt>${k}</dt><dd>${val}</dd></div>`).join("");
  $("main").innerHTML = (saveFailed ? `<p class="melding slecht">Je browser bewaart niets. Kopieer je spelcode bij Data voordat je sluit.</p>` : "")
    + (notice ? `<p class="melding ${notice.tone}" role="status">${esc(notice.text)}</p>` : "") + PAGES[v](s, me, now);
}

/** Voert een handeling uit op de laatste stand, bewaart en tekent opnieuw. */
function act(work: (s: State, me: P, now: number) => Result) {
  if (!state) return;
  const [tone, text] = work(state, state.players[0]!, Date.now());
  notice = { tone, text };
  save();
  draw();
  // Op een telefoon staat het formulier vaak lager dan de melding.
  if ($(".melding").getBoundingClientRect().top < $("#status").getBoundingClientRect().bottom) scrollTo(0, 0);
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
  }
  for (const x of [...s.street, ...s.book]) x.at -= ms;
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
      case "buy": return buy(s, me, now, id);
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
    notice = { tone: "goed", text: `Welkom, ${name}. Kies hieronder je eerste misdaad.` };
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
      draw();
      scrollTo(0, 0);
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
  if (redraw && !typing && !["bank", "data", "owner", "smokkelen"].includes(view())) draw();
}, 500);

$("#intro").textContent = `Je begint als ${RANKS[0].name} met ${formatMoney(START.cash)} op zak. Pleeg misdaden, zet je geld veilig en werk je op tot ${RANKS.at(-1)!.name}.`;
$("#types").innerHTML = `<legend style="font-weight:500;margin-bottom:6px">Kies je type</legend>` + Object.entries(PLAYER_TYPES).map(([id, t], i) => `<label class="keus"><input type="radio" name="type" value="${id}"${i ? "" : " checked"}><span><b>${t.name}</b><br><span class="mist klein">${t.description}</span></span></label>`).join("");
load();
if (state) runBots(state, Date.now()), save();
draw();
