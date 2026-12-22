/**
 * Solo-versie in de browser. Regels, kansen en teksten komen uit src/config en src/game,
 * dus gelijk aan het echte spel. Hier is geen server: valsspelen kan, samen spelen niet.
 */
import { BOTS, COOLDOWNS, CRIME, CRIMES, PLAYER_TYPES, RANKS, START } from "@/config/balance";
import { crimeChanceBp, rollCrime } from "@/game/crime";
import { formatChance, formatDateTime, formatDuration, formatMoney, formatNumber } from "@/game/format";
import { parseAmount } from "@/game/money";
import { secureRng as rng } from "@/game/random";
import { rankProgress } from "@/game/ranks";

type Type = keyof typeof PLAYER_TYPES;
interface Stat { attempts: number; successes: number; jailed: number; loot: bigint }
interface P { name: string; type: Type; bot: boolean; cash: bigint; bank: bigint; points: number; ready: number; jail: number; why: string; stats: Record<string, Stat> }
interface State {
  v: 1;
  players: P[]; // [0] ben jij
  street: { at: number; name: string; crime: string; result: "Gelukt" | "Gepakt" | "Mislukt" }[];
  book: { at: number; what: string; bank: boolean; amount: bigint; balance: bigint }[];
  created: bigint;
  tick: number;
}

const KEY = "nachthaven-solo";
const TICK = 15_000;
const HOUR = 3_600_000;
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pack = (s: State) => JSON.stringify(s, (_, v) => (typeof v === "bigint" ? `${v}n` : v));
const unpack = (text: string): State => {
  const s = JSON.parse(text, (_, v) => (typeof v === "string" && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v));
  if (s?.v !== 1 || !s.players?.[0]?.name || typeof s.players[0].cash !== "bigint") throw new Error("Ongeldig");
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

const newPlayer = (name: string, type: Type, bot: boolean): P => ({
  name, type, bot, cash: START.cash, bank: 0n, points: 0, ready: 0, jail: 0, why: "", stats: {},
});
const statOf = (p: P, id: string) => (p.stats[id] ??= { attempts: 0, successes: 0, jailed: 0, loot: 0n });

function book(s: State, p: P, at: number, what: string, bank: boolean, amount: bigint) {
  if (bank) p.bank += amount;
  else p.cash += amount;
  if (p.bot) return;
  s.book.unshift({ at, what, bank, amount, balance: bank ? p.bank : p.cash });
  s.book.length = Math.min(s.book.length, 30);
}

/** Geeft null als de speler nog moet wachten of vastzit. */
function crime(s: State, p: P, id: string, at: number) {
  const c = CRIMES.find((x) => x.id === id);
  if (!c || p.ready > at || p.jail > at) return null;
  const stat = statOf(p, id);
  const o = rollCrime(c, stat, rng);
  p.ready = at + COOLDOWNS.crime.seconds * 1_000;
  stat.attempts++;
  if (o.success) {
    stat.successes++;
    stat.loot += o.reward;
    s.created += o.reward;
    p.points += o.rankPoints;
    book(s, p, at, `Misdaad: ${c.name}`, false, o.reward);
  }
  if (o.jailSeconds) {
    stat.jailed++;
    p.jail = at + o.jailSeconds * 1_000;
    p.why = c.name;
  }
  s.street.unshift({ at, name: p.name, crime: c.name, result: o.success ? "Gelukt" : o.jailSeconds ? "Gepakt" : "Mislukt" });
  s.street.length = Math.min(s.street.length, 12);
  return o;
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
      crime(s, b, CRIMES[rng(CRIMES.length)]!.id, s.tick);
    }
  }
}

function newGame(name: string, type: Type): State {
  const now = Date.now();
  const types = Object.keys(PLAYER_TYPES) as Type[];
  const me = newPlayer(name, type, false);
  const players = [me, ...BOTS.names.map((n) => newPlayer(n, types[rng(types.length)]!, true))];
  const s: State = { v: 1, players, street: [], book: [], created: START.cash * BigInt(players.length), tick: now - 6 * HOUR };
  s.book.push({ at: now, what: "Startgeld", bank: false, amount: START.cash, balance: START.cash });
  runBots(s, now); // de wereld draait al zes uur
  return s;
}

// --- Schermen --------------------------------------------------------------

const VIEWS = {
  hoofdkwartier: "Hoofdkwartier", misdaad: "Misdaad", bank: "Bank", gevangenis: "Gevangenis", spelers: "Spelers", rangen: "Rangen", data: "Data",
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
const title = (h: string, p = "") => `<header><h1>${h}</h1>${p ? `<p class="mist" style="margin-top:6px">${p}</p>` : ""}</header>`;

const PAGES: Record<View, (s: State, me: P, now: number) => string> = {
  hoofdkwartier(s, me) {
    const r = rankProgress(me.points);
    const limits = RANKS[r.index]!;
    return title("Hoofdkwartier", `${esc(me.name)}, ${PLAYER_TYPES[me.type].name}`)
      + panel("Rang", `<div class="pad"><div class="rij"><b class="vul">${r.name}</b><span class="mist">${r.next ?? "Hoogste rang"}</span></div>${bar(r.percent)}<p class="mist klein">${r.percent}% · Meenemen: ${limits.drink} drank, ${limits.drugs} drugs</p></div>`)
      + panel("Op straat", table([], s.street.map((x) => [
          `<span class="mist">${formatDateTime(new Date(x.at)).slice(-5)}</span>`,
          `<b>${esc(x.name)}</b> <span class="mist">${esc(x.crime)}</span>`,
          `<span class="${x.result === "Gelukt" ? "goed" : x.result === "Gepakt" ? "slecht" : "mist"}">${esc(x.result)}</span>`,
        ]), [2]))
      + `<div class="twee">${panel("Wachttijden", table([], Object.entries(COOLDOWNS).map(([id, c]) => [c.name, id === "crime" ? timer(me.ready) : `<span class="mist">Komt later</span>`]), [1]))}${panel("Pogingen", table(["Misdaad", "Gelukt", "Totaal"], CRIMES.map((c) => [c.name, formatNumber(me.stats[c.id]?.successes ?? 0), formatNumber(me.stats[c.id]?.attempts ?? 0)]), [1, 2]))}</div>`;
  },
  misdaad(_s, me, now) {
    const wait = Math.max(me.ready, me.jail);
    return title("Misdaad", "Kies een misdaad. Je kans groeit met elke poging op dezelfde misdaad. Mislukt het, dan kun je in de gevangenis komen.")
      + (wait > now ? `<p class="mist">${me.jail > now ? "Je zit vast. Verder over" : "Volgende misdaad over"} <b style="color:var(--tekst)">${timer(wait)}</b></p>` : "")
      + panel("", CRIMES.map((c) => {
          const st = me.stats[c.id] ?? { attempts: 0, successes: 0 };
          const chance = crimeChanceBp(c, st);
          return `<div class="misdaad rij"><div class="vul"><b>${c.name}</b><p class="mist klein">${formatMoney(c.reward.min)} tot ${formatMoney(c.reward.max)}${st.attempts ? ` · ${formatNumber(st.successes)} van ${formatNumber(st.attempts)} gelukt` : ""}</p>${bar(chance / 100)}</div><b>${formatChance(chance)}</b><button class="vol" data-crime="${c.id}" aria-label="Plegen: ${c.name}"${wait > now ? " disabled" : ""}>Plegen</button></div>`;
        }).join(""));
  },
  bank(s, me, now) {
    const off = me.jail > now ? " disabled" : "";
    return title("Bank", off ? "Je zit in de gevangenis. De bank is dicht tot je vrij bent." : "Aanvallers komen in een latere versie. Dan is geld op de bank veilig en contant geld niet.")
      + `<div class="twee">${panel("Storten of opnemen", `<form class="pad" id="eigen"><label>Bedrag<input id="bedrag" inputmode="numeric" autocomplete="off" required value="${me.cash > 0n ? me.cash : ""}"></label><div class="rij"><button class="vol vul" value="in"${off}>Storten</button><button class="vul" value="uit"${off}>Opnemen</button></div></form>`)}${panel("Overmaken aan een speler", `<form class="pad" id="over"><label>Speler<input id="aan" list="namen" autocomplete="off" required></label><datalist id="namen">${s.players.slice(1).map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist><label>Bedrag<input id="overbedrag" inputmode="numeric" autocomplete="off" required></label><button class="vol"${off}>Overmaken</button></form>`)}</div>`
      + panel("Laatste mutaties", table(["Wanneer", "Wat", "Rekening", "Bedrag", "Saldo"], s.book.map((b) => [formatDateTime(new Date(b.at)), esc(b.what), b.bank ? "Bank" : "Contant", `<span class="${b.amount > 0n ? "goed" : ""}">${formatMoney(b.amount)}</span>`, formatMoney(b.balance)]), [3, 4]));
  },
  gevangenis(s, me, now) {
    const inside = s.players.filter((p) => p.jail > now).sort((a, b) => b.jail - a.jail);
    return title("Gevangenis", me.jail > now ? `Je zit vast voor: ${esc(me.why)}. Nog ${timer(me.jail, "even")}.` : "Je bent vrij. Uitbreken en uitkopen komen in fase 2.")
      + panel("Wie zit er vast", inside.length ? table(["Speler", "Reden", "Vrij over"], inside.map((p) => [esc(p.name), esc(p.why), timer(p.jail, "Vrij")]), [2]) : `<p class="pad mist">De cellen zijn leeg.</p>`);
  },
  spelers(s, me) {
    const all = [...s.players].sort((a, b) => b.points - a.points);
    return title("Spelers", "Op volgorde van rang. Iedereen behalve jij is een computerspeler.")
      + panel("", table(["", "Speler", "Rang", "Vermogen"], all.map((p, i) => [String(i + 1), `${esc(p.name)}${p === me ? " (jij)" : ""}`, rankProgress(p.points).name, formatMoney(p.cash + p.bank)]), [3], all.indexOf(me)));
  },
  rangen(_s, me) {
    const mine = rankProgress(me.points).index;
    return title("Rangen", "Je stijgt door geslaagde misdaden.")
      + panel("", table(["Rang", "Drank", "Drugs", "Eerpunten per week", "Moordpunten"], RANKS.map((r) => [r.name, `${r.drink}`, `${r.drugs}`, `${r.honorPerWeek}`, `${r.murderPoints}`]), [1, 2, 3, 4], mine));
  },
  data(s, me) {
    const sum = (group: P[]) => CRIMES.map((c) => {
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
      + panel("Jij", table(head, sum([me]), [1, 2, 3, 4, 5]))
      + panel("Geld in omloop", table([], [["Uitgegeven als startgeld en buit", formatMoney(s.created)], ["Saldo's van alle spelers", formatMoney(supply)], ["Onverklaard", formatMoney(supply - s.created)]], [1]))
      + panel("Voortgang meenemen of wissen", `<form class="pad" id="code"><p class="mist klein">Kopieer deze code om je spel te bewaren of op een ander apparaat verder te spelen. Plak hem daar en kies Laden.</p><label>Spelcode<textarea id="spelcode" rows="3" spellcheck="false">${btoa(pack(s))}</textarea></label><div class="rij"><button class="vul" value="kopie">Kopiëren</button><button class="vul" value="laad">Laden</button><button class="vul slecht" value="wis">Wissen</button></div></form>`);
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
  const items: [string, string, boolean?][] = [
    ["Contant", formatMoney(me.cash), true], ["Bank", formatMoney(me.bank), true], ["Rang", `${rank.name} <span class="mist">${rank.percent}%</span>`, true],
    ["Gezondheid", "100%"], ["Power", "0"], ["Kogels", "0"], ["Land", START.country], ["Misdaad", timer(me.ready), true],
  ];
  if (me.jail > now) items.push(["Gevangenis", `<span class="slecht">${timer(me.jail, "Vrij")}</span>`, true]);
  $("#status").innerHTML = items.map(([k, val, w]) => `<div${w ? ' class="w"' : ""}><dt>${k}</dt><dd>${val}</dd></div>`).join("");
  $("main").innerHTML = (saveFailed ? `<p class="melding slecht">Je browser bewaart niets. Kopieer je spelcode bij Data voordat je sluit.</p>` : "")
    + (notice ? `<p class="melding ${notice.tone}" role="status">${esc(notice.text)}</p>` : "") + PAGES[v](s, me, now);
}

/** Voert een handeling uit op de laatste stand, bewaart en tekent opnieuw. */
function act(work: (s: State, me: P, now: number) => [string, string]) {
  if (!state) return;
  const [tone, text] = work(state, state.players[0]!, Date.now());
  notice = { tone, text };
  save();
  draw();
  // Op een telefoon staat het formulier vaak lager dan de melding.
  if ($(".melding").getBoundingClientRect().top < $("#status").getBoundingClientRect().bottom) scrollTo(0, 0);
}

const jailed = (me: P, now: number): [string, string] | null => (me.jail > now ? ["slecht", `Je zit in de gevangenis, nog ${formatDuration((me.jail - now) / 1_000)}.`] : null);

document.addEventListener("click", (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>("[data-crime]")?.dataset.crime;
  if (!id) return;
  act((s, me, now) => {
    const before = rankProgress(me.points).index;
    const o = crime(s, me, id, now);
    if (!o) return ["slecht", "Je moet nog even wachten."];
    const after = rankProgress(me.points);
    if (o.success) return ["goed", `Gelukt. Je pakt ${formatMoney(o.reward)} contant.${after.index > before ? ` Je bent nu ${after.name}.` : ""}`];
    if (o.jailSeconds) return ["slecht", `Mislukt en gepakt. Je zit ${formatDuration(o.jailSeconds)} in de gevangenis.`];
    return ["mist", "Mislukt, maar je komt weg. Je kans is wel iets gegroeid."];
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
      const stuck = jailed(me, now);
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
      const stuck = jailed(me, now);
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
  const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? "");
  if (state.tick + TICK <= now && !document.hidden) {
    runBots(state, now);
    save();
    if (["hoofdkwartier", "gevangenis", "spelers"].includes(view())) redraw = true;
  }
  if (redraw && !typing && !["bank", "data"].includes(view())) draw();
}, 500);

$("#intro").textContent = `Je begint als ${RANKS[0].name} met ${formatMoney(START.cash)} op zak. Pleeg misdaden, zet je geld veilig en werk je op tot ${RANKS.at(-1)!.name}.`;
$("#types").innerHTML = `<legend style="font-weight:500;margin-bottom:6px">Kies je type</legend>` + Object.entries(PLAYER_TYPES).map(([id, t], i) => `<label class="keus"><input type="radio" name="type" value="${id}"${i ? "" : " checked"}><span><b>${t.name}</b><br><span class="mist klein">${t.description}</span></span></label>`).join("");
load();
if (state) runBots(state, Date.now()), save();
draw();
