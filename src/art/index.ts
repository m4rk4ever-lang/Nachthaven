/**
 * Alle afbeeldingen: eigen tekeningen als SVG-tekst, zonder externe bestanden.
 * Gedeeld door het echte spel en de solo-versie. Auto's zijn bedachte modellen zonder merk.
 */
const LAMP = "#f5a53a";
const glow = (x: number, y: number, r: number, c = LAMP, o = 0.35) =>
  [1, 0.72, 0.48, 0.26].map((k) => `<circle cx="${x}" cy="${y}" r="${r * k}" fill="${c}" opacity="${(o * 0.38).toFixed(2)}"/>`).join("");
const windows = (x: number, y: number, cols: number, rows: number, lit: number) =>
  Array.from({ length: cols * rows }, (_, i) => {
    const on = (i * 7 + lit) % 5 === 0;
    return `<rect x="${x + (i % cols) * 13}" y="${y + Math.floor(i / cols) * 17}" width="7" height="10" fill="${on ? LAMP : "#0f1c1f"}" opacity="${on ? 0.85 : 1}"/>`;
  }).join("");
const building = (x: number, w: number, h: number, c: string, lit: number, base = 150) =>
  `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="${c}"/>${windows(x + 8, base - h + 10, Math.floor((w - 10) / 13), Math.floor((h - 14) / 17), lit)}`;
const person = (x: number, y: number, s = 1, c = "#060c0d") =>
  `<g transform="translate(${x} ${y}) scale(${s})" fill="${c}"><circle cx="0" cy="-41" r="5.5"/><path d="M-9-45h18v2h-18zM-5-51h10v7h-10z"/><path d="M-8-34q8-4 16 0l3 20h-4l-1 14h-5l-1-12-1 12h-5l-1-14h-4z"/></g>`;
const scene = (body: string, sky = "#13262b") =>
  `<svg viewBox="0 0 600 170" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="600" height="170" fill="${sky}"/>${body}</svg>`;
const moon = (x: number, y: number, r = 17) => `${glow(x, y, r * 3, "#dfe9e0", 0.25)}<circle cx="${x}" cy="${y}" r="${r}" fill="#dfe9e0"/>`;
const skyline = [building(0, 70, 95, "#182d32", 1), building(74, 48, 70, "#1b3338", 3), building(126, 62, 118, "#16292d", 2), building(420, 58, 104, "#182d32", 4), building(482, 50, 76, "#1b3338", 1), building(536, 64, 122, "#16292d", 0)].join("");
const lantern = (x: number) => `<path d="M${x} 150V58h16" fill="none" stroke="#050a0b" stroke-width="3"/>${glow(x + 17, 62, 48)}<path d="M${x + 11} 58h13l-3 6h-7z" fill="#ffd9a0"/>`;

// --- Auto's -----------------------------------------------------------------

type Shape = { body: string; glass: string; wheels: [number, number]; r?: number };
const SHAPES = {
  hatch: { body: "M22 66q-4-18 8-22l18-4 20-18q4-3 12-3h40q8 0 12 5l14 18 22 5q10 3 9 19z", glass: "M58 40l16-14q2-2 7-2h14v16zM101 24h17q5 0 8 4l9 12h-34z", wheels: [54, 142] },
  estate: { body: "M16 66q-4-18 6-24l8-20q2-4 9-4h78q7 0 12 5l17 16 26 5q11 3 10 22z", glass: "M36 38l5-13h26v13zM72 25h27v13H72zM104 25h13q5 0 9 4l10 9h-32z", wheels: [48, 148] },
  sport: { body: "M12 66q-2-16 10-18l34-6 24-14q6-3 14-3h16q9 0 18 5l22 13 28 5q14 3 12 18z", glass: "M66 42l19-11q4-2 9-2h6v13zM106 29h5q7 0 13 4l14 9h-32z", wheels: [48, 150], r: 13 },
  sedan: { body: "M12 66q-3-17 8-21l30-4 20-17q4-4 12-4h34q8 0 13 5l17 16 32 5q12 3 11 20z", glass: "M58 40l17-14q3-2 7-2h15v16zM103 24h13q6 0 10 4l12 12h-35z", wheels: [46, 150] },
  coupe: { body: "M10 66q-3-17 9-21l36-6 22-15q6-4 15-4h12q10 0 19 6l24 15 30 5q14 3 12 20z", glass: "M66 40l18-12q4-3 10-3h32l17 15z", wheels: [46, 150], r: 13 },
  limo: { body: "M4 66q-3-18 8-22l24-3 16-17q4-5 12-5h74q8 0 13 5l15 16 24 4q9 3 8 22z", glass: "M42 40l14-14q2-2 6-2h14v16zM82 24h24v16H82zM112 24h25q5 0 9 4l11 12h-45z", wheels: [38, 160] },
} satisfies Record<string, Shape>;

const car = (shape: keyof typeof SHAPES, color: string, extra = "", rim = "#8fa3a3") => {
  const s: Shape = SHAPES[shape];
  const r = s.r ?? 12;
  const front = Number(/(\d+) 66q/.exec(s.body)?.[1] ?? 12);
  return `<g><ellipse cx="100" cy="78" rx="92" ry="5" fill="#03080a" opacity=".7"/>
<path d="${s.body}" fill="${color}"/><path d="${s.body}" fill="#fff" opacity=".1" transform="translate(9 3.2) scale(.91 .88)"/>
<path d="M${front + 4} 58H188" stroke="#000" stroke-width="7" opacity=".2"/><path d="${s.glass}" fill="#b9d3d6"/><path d="${s.glass}" fill="#0b1719" opacity=".62" transform="translate(5 3) scale(.95 .92)"/>
<path d="M101 42v20M113 47h8" stroke="#000" stroke-width="1.4" opacity=".45"/>${extra}
<rect x="176" y="50" width="11" height="6" rx="3" fill="#ffe6b8"/>${glow(186, 53, 15, "#ffe6b8", 0.5)}<rect x="${front + 2}" y="50" width="7" height="6" rx="2" fill="#e8503a"/>
${s.wheels.map((x) => `<circle cx="${x}" cy="66" r="${r + 2.5}" fill="#071012"/><circle cx="${x}" cy="66" r="${r}" fill="#1a2224"/><circle cx="${x}" cy="66" r="${r * 0.6}" fill="${rim}"/><path d="M${x} ${66 - r * 0.6}V${66 + r * 0.6}M${x - r * 0.6} 66h${r * 1.2}M${x - r * 0.4} ${66 - r * 0.4}l${r * 0.8} ${r * 0.8}M${x - r * 0.4} ${66 + r * 0.4}l${r * 0.8}-${r * 0.8}" stroke="#1a2224" stroke-width="1.6"/>`).join("")}</g>`;
};
const item = (body: string, view = "0 0 200 90") => `<svg viewBox="${view}" aria-hidden="true">${body}</svg>`;

const CARS: Record<string, string> = {
  duin: car("hatch", "#8a7a5c", `<path d="M34 52q8-7 15 1l-4 7q-8 1-11-8zM122 46q9-1 11 7l-9 3z" fill="#5e4228"/>`, "#6b5a45"),
  kievit: car("estate", "#5f7f8c", `<path d="M44 16h72" stroke="#2a3b41" stroke-width="2.5"/>`),
  polder: car("hatch", "#c8452f", `<path d="M66 20l8 0M20 40l14-3v4l-13 3z" fill="#8f2d1e"/><path d="M40 52h130" stroke="#f3e6d0" stroke-width="3"/>`),
  brasem: car("sedan", "#3f6b52"),
  havik: car("coupe", "#d9a22b", `<path d="M16 38h22v-3H12zM20 38v8" stroke="#8c6412" stroke-width="2" fill="#8c6412"/>`),
  noorderlicht: car("sport", "#3a5fa8", `<path d="M40 50q60-10 132-2" stroke="#7fe0c0" stroke-width="2.5" fill="none"/>`, "#cfd8d8"),
  wolfram: car("sport", "#23282b", `<path d="M14 42h26v-4H9zM20 42v7M34 42v5" stroke="#e8503a" stroke-width="2" fill="#23282b"/><path d="M60 52l70-1" stroke="#e8503a" stroke-width="2"/>`, "#e8503a"),
  kroon: car("limo", "#5a1f33", `<path d="M10 55h176" stroke="#e8c77a" stroke-width="2"/><path d="M181 40l2-6 3 6z" fill="#e8c77a"/>`, "#e8c77a"),
};

// --- Voorwerpen, waar en doelen ----------------------------------------------

const plane = (size: number, color: string, engines: number) =>
  `${glow(150, 20, 28, "#dfe9e0", 0.2)}<g transform="translate(100 46) scale(${size})"><path d="M-78 2q4-9 20-10h104q22 0 34 11-10 9-30 9h-98q-22 0-30-10z" fill="${color}"/><path d="M-76-2l-12-24h13l20 19z" fill="${color}"/><path d="M-76-2l-12-24h13l20 19z" opacity=".25"/><path d="M-6 5h30l-32 30h-14z" fill="#c9d5d5"/><path d="M8-9l-14-15h9l24 15z" fill="#93a5a6"/>${Array.from({ length: 7 }, (_, i) => `<circle cx="${-38 + i * 13}" cy="-2" r="2.6" fill="#16292d"/>`).join("")}<path d="M56-5q12 1 17 6H58z" fill="#16292d"/>${engines ? `<rect x="-14" y="17" width="20" height="7" rx="3" fill="#5c7073"/>` : `<path d="M81-14v34" stroke="#c9d5d5" stroke-width="3" opacity=".7"/>`}${engines > 1 ? `<rect x="-50" y="-15" width="24" height="8" rx="4" fill="#5c7073"/>` : ""}</g>`;
const bottle = (x: number, c: string, label: string, tall = 0) =>
  `<path d="M${x - 6} ${16 - tall}h12v18q9 5 9 14v30q0 3-3 3h-24q-3 0-3-3V48q0-9 9-14z" fill="${c}"/><rect x="${x - 15}" y="52" width="30" height="16" fill="${label}"/><path d="M${x - 10} 46v28" stroke="#fff" stroke-width="2.5" opacity=".3"/><rect x="${x - 7}" y="${12 - tall}" width="14" height="6" fill="#d8b25a"/>`;
const crate = `<path d="M34 80h132" stroke="#03080a" stroke-width="5"/>`;

const ITEMS: Record<string, string> = {
  schroevendraaier: `<g transform="rotate(-24 100 45)"><rect x="24" y="36" width="62" height="18" rx="8" fill="#d2542f"/><path d="M34 41h44M34 49h44" stroke="#8a3218" stroke-width="2.5"/><rect x="86" y="41" width="78" height="8" fill="#b8c6c7"/><path d="M164 39l14 3v6l-14 3z" fill="#dfe8e8"/></g>`,
  lockpicks: `<rect x="40" y="20" width="120" height="54" rx="5" fill="#5b3d28"/><path d="M40 52h120" stroke="#3d2718" stroke-width="4"/>${[58, 78, 98, 118, 138].map((x, i) => `<path d="M${x} 66V${26 - (i % 2) * 6}l${i % 2 ? 7 : -6} -4" stroke="#cfdada" stroke-width="3.5" fill="none"/>`).join("")}<path d="M40 56h120v12H40z" fill="#74503a"/>`,
  zender: `${glow(136, 24, 26, "#7fe0c0", 0.5)}<path d="M132 26V8" stroke="#8fa3a3" stroke-width="3"/><rect x="62" y="22" width="78" height="58" rx="7" fill="#2b3a3e"/><rect x="70" y="30" width="62" height="24" rx="3" fill="#0b1f1a"/><path d="M74 43l8-6 7 10 9-14 8 12 8-5h12" stroke="#7fe0c0" stroke-width="2.4" fill="none"/>${[76, 90, 104, 118].map((x, i) => `<circle cx="${x + 5}" cy="67" r="4.5" fill="${i === 3 ? "#e8503a" : "#6f8488"}"/>`).join("")}`,
  vliegtuig1: plane(0.72, "#c8452f", 0),
  vliegtuig2: plane(0.86, "#5f7f8c", 1),
  vliegtuig3: plane(0.98, "#dfe6e2", 1),
  vliegtuig4: plane(1.08, "#5a676c", 2),
  bier: `${crate}${[70, 100, 130].map((x) => bottle(x, "#7a4a1c", "#e9dcb8")).join("")}`,
  wijn: `${crate}${bottle(82, "#2f4a35", "#efe6d2", 6)}${bottle(120, "#4f1628", "#efe6d2", 6)}`,
  whisky: `${crate}<path d="M80 30h40l8 12v32q0 4-4 4H76q-4 0-4-4V42z" fill="#c67a24"/><path d="M80 30h40l8 12H72z" fill="#e2dccb" opacity=".45"/><rect x="92" y="14" width="16" height="16" fill="#3b2a1c"/><rect x="80" y="48" width="40" height="18" fill="#12181a"/><path d="M86 57h28" stroke="#d8b25a" stroke-width="3"/><path d="M140 54h26v20q0 4-4 4h-18q-4 0-4-4z" fill="#cfe0e0" opacity=".35"/><path d="M141 64h24v10q0 3-3 3h-18q-3 0-3-3z" fill="#c67a24"/>`,
  wiet: `${crate}<rect x="66" y="26" width="68" height="52" rx="5" fill="#8a7a5c"/><path d="M66 38h68" stroke="#5e5240" stroke-width="3"/><path d="M100 72V50M100 60q-20-1-24-13 15-1 24 13zM100 60q20-1 24-13-15-1-24 13zM100 56q-8-8 0-15 8 7 0 15z" stroke="#24492f" stroke-width="2" fill="#4f9a5e"/>`,
  xtc: `${crate}<path d="M72 18h56l5 58q0 3-3 3H70q-3 0-3-3z" fill="#cfe0e0" opacity=".3"/>${[[82, 70], [98, 70], [114, 70], [90, 60], [106, 60], [120, 61], [84, 51], [99, 50], [114, 50]].map(([x, y], i) => `<ellipse cx="${x}" cy="${y}" rx="7" ry="4.6" fill="${["#e87aa0", "#7fb8e0", "#f0cf5a"][i % 3]}"/>`).join("")}<path d="M72 24h56" stroke="#e8503a" stroke-width="4"/>`,
  cocaine: `${crate}${[[44, 52], [104, 52], [74, 26]].map(([x, y]) => `<rect x="${x}" y="${y}" width="56" height="25" rx="3" fill="#e4e8e4"/><path d="M${x! + 28} ${y}v25M${x} ${y! + 12}h56" stroke="#a8885a" stroke-width="5"/>`).join("")}`,
  // Misdaden en gijzelingen
  markt: `<path d="M36 34h128l10 18H26z" fill="#c8452f"/>${[0, 1, 2, 3].map((i) => `<path d="M${54 + i * 32} 34h16l3 18h-20z" fill="#efe6d2"/>`).join("")}<path d="M38 52v30M162 52v30" stroke="#5e4228" stroke-width="4"/><rect x="34" y="66" width="132" height="14" fill="#74503a"/>${[56, 72, 88, 104, 120, 136].map((x, i) => `<circle cx="${x}" cy="63" r="7" fill="${i % 2 ? "#d9a22b" : "#4f9a5e"}"/>`).join("")}`,
  fiets: `<g fill="none" stroke="#9db1ae" stroke-width="3.5"><circle cx="66" cy="58" r="20"/><circle cx="136" cy="58" r="20"/></g><path d="M66 58l20-28h38l12 28M86 30l14 28 24-28M100 58H66" fill="none" stroke="${LAMP}" stroke-width="4.5"/><path d="M76 24h20M120 18h14l-10 12" stroke="#dfe6e2" stroke-width="4" fill="none"/>`,
  kassa: `<rect x="52" y="42" width="96" height="36" rx="4" fill="#5f7f8c"/><path d="M64 42l8-24h56l8 24z" fill="#7896a1"/><rect x="80" y="22" width="40" height="11" fill="#0b1f1a"/><path d="M85 28h24" stroke="#7fe0c0" stroke-width="3"/><rect x="46" y="62" width="108" height="18" rx="2" fill="#2b3a3e"/><path d="M58 62l8-12h36l-6 12z" fill="#7fcf9c"/><circle cx="100" cy="71" r="3" fill="${LAMP}"/>`,
  villa: `<path d="M30 42l70-30 70 30z" fill="#6b3a2c"/><rect x="42" y="42" width="116" height="38" fill="#d6cdb8"/>${[54, 126].map((x) => `<rect x="${x}" y="49" width="20" height="17" fill="${x === 54 ? LAMP : "#16292d"}"/>`).join("")}<rect x="90" y="50" width="20" height="30" fill="#3d2718"/><path d="M84 48v32M116 48v32" stroke="#efe9da" stroke-width="5"/>`,
  juwelier: `${glow(100, 40, 38, "#9fe3ee", 0.35)}<path d="M66 32l14-18h40l14 18-34 44z" fill="#8fdbe8"/><path d="M66 32h68M80 14l10 18 10-18 10 18 10-18M90 32l10 44 10-44" stroke="#e9fbff" stroke-width="2" fill="none"/><path d="M66 32h24l10 44z" opacity=".15"/>`,
  winkelier: `<rect x="40" y="22" width="120" height="58" fill="#3f5a5f"/><path d="M36 22h128v10H36z" fill="#4f9a5e"/><rect x="50" y="40" width="52" height="28" fill="#f3d79a"/><rect x="116" y="40" width="30" height="40" fill="#16292d"/>${person(76, 72, 0.62, "#2c2016")}`,
  vastgoed: `${building(44, 48, 66, "#3f5a5f", 2, 80)}${building(98, 62, 52, "#5c7073", 1, 80)}${person(94, 80, 0.72)}`,
  bankdirecteur: `<path d="M36 34l64-24 64 24z" fill="#cfc8b4"/><path d="M44 34h112v6H44zM38 74h124v7H38z" fill="#b8b09a"/>${[52, 78, 112, 138].map((x) => `<rect x="${x}" y="40" width="10" height="34" fill="#dcd5c2"/>`).join("")}${person(100, 76, 0.7)}`,
};

// --- Sfeerbeelden boven de schermen -------------------------------------------

const place = (what: string, x: number, y: number, s: number) => `<g transform="translate(${x} ${y}) scale(${s})">${what}</g>`;
const road = `<rect y="150" width="600" height="20" fill="#0a1315"/><path d="M0 161h600" stroke="#9db1ae" stroke-width="2" stroke-dasharray="26 22" opacity=".45"/>`;

export const SCENES = {
  hoofdkwartier: scene(`<rect width="600" height="170" fill="#2a1d17"/><rect x="60" y="14" width="190" height="96" fill="#13262b"/>${moon(210, 40, 11)}<g transform="translate(60 22) scale(.55)">${skyline}</g><rect x="250" y="0" width="350" height="170" fill="#2a1d17"/><path d="M60 14h190v96H60zM155 14v96M60 62h190" fill="none" stroke="#170f0b" stroke-width="7"/>${glow(420, 78, 110)}<rect x="0" y="128" width="600" height="42" fill="#5b3420"/><path d="M0 128h600" stroke="#8a5432" stroke-width="4"/><path d="M420 128v-34M402 128h36" stroke="#d8b25a" stroke-width="5"/><path d="M392 94q28-34 56 0z" fill="#3f7a5c"/>${place(ITEMS.whisky!, 462, 60, 0.86)}<path d="M290 126l54-9 8 9-52 6z" fill="#dfd6c0"/><path d="M302 124l36-6" stroke="#6b5a45" stroke-width="2"/>`),
  misdaad: scene(`${skyline}<path d="M190 0h70v150h-70zM350 0h68v150h-68z" fill="#0f1e21"/>${lantern(244)}${person(312, 152, 1.25)}${person(384, 152, 1.05, "#0a1416")}<path d="M236 150h150l60 20H180z" fill="${LAMP}" opacity=".12"/>${road}`),
  autos: scene(`${skyline}${lantern(200)}${lantern(470)}${road}${place(CARS.havik!, 240, 72, 1.02)}${person(222, 156, 1.05)}`),
  garage: scene(`<path d="M0 20h600M0 52h600M0 84h600" stroke="#1b3338" stroke-width="3"/><path d="M150 0l-50 130h180zM450 0l-90 130h190z" fill="${LAMP}" opacity=".1"/><path d="M130 0h40l-6 9h-28zM430 0h40l-6 9h-28z" fill="#ffd9a0"/><rect y="138" width="600" height="32" fill="#0c181b"/>${place(CARS.brasem!, 78, 62, 1.05)}${place(CARS.wolfram!, 330, 62, 1.05)}`, "#16292d"),
  gijzelen: scene(`<path d="M0 0h600v150H0z" fill="#1a2f34"/>${Array.from({ length: 13 }, (_, i) => `<path d="M${i * 50} 0v150" stroke="#142529" stroke-width="4"/>`).join("")}<rect x="60" y="30" width="120" height="120" fill="#0b1618"/>${glow(300, 26, 90)}<path d="M300 0v18" stroke="#050a0b" stroke-width="3"/><circle cx="300" cy="24" r="7" fill="#ffd9a0"/><path d="M300 28l-70 122h140z" fill="${LAMP}" opacity=".13"/><path d="M282 150v-34h36v34M282 128h36" stroke="#6b4a30" stroke-width="5" fill="none"/>${person(300, 142, 0.9, "#0a1012")}${person(222, 153, 1.2)}${person(392, 153, 1.2)}<rect x="440" y="62" width="150" height="78" rx="10" fill="#31474c"/><rect x="452" y="74" width="34" height="26" fill="#0b1719"/><path d="M520 62v78" stroke="#22363b" stroke-width="3"/><circle cx="474" cy="142" r="15" fill="#071012"/><circle cx="560" cy="142" r="15" fill="#071012"/><rect y="152" width="600" height="18" fill="#0a1315"/>`),
  gevangenis: scene(`<rect width="600" height="170" fill="#25383c"/>${Array.from({ length: 6 }, (_, r) => Array.from({ length: 11 }, (_, c) => `<rect x="${c * 60 - (r % 2) * 30}" y="${r * 29}" width="57" height="26" fill="#2c4348"/>`).join("")).join("")}<rect x="250" y="14" width="100" height="54" fill="#0f2226"/>${moon(322, 36, 10)}<path d="M275 14v54M300 14v54M325 14v54" stroke="#0a1315" stroke-width="5"/><path d="M250 68l-90 102h230l-40-102z" fill="#dfe9e0" opacity=".07"/><path d="M180 128h160v8H180zM190 136v24M330 136v24" fill="#4a3322" stroke="#4a3322" stroke-width="5"/>${person(262, 146, 1.1)}${Array.from({ length: 13 }, (_, i) => `<path d="M${i * 50} 0v170" stroke="#0b1416" stroke-width="9"/><path d="M${i * 50 - 2} 0v170" stroke="#5c7073" stroke-width="2"/>`).join("")}<path d="M0 22h600M0 158h600" stroke="#0b1416" stroke-width="8"/>`),
  bank: scene(`<rect width="600" height="170" fill="#1d3238"/>${Array.from({ length: 5 }, (_, r) => Array.from({ length: 12 }, (_, c) => `<rect x="${c * 50 + 4}" y="${r * 30 + 4}" width="42" height="23" fill="#27424a"/><circle cx="${c * 50 + 25}" cy="${r * 30 + 16}" r="2.5" fill="#d8b25a"/>`).join("")).join("")}<circle cx="300" cy="82" r="76" fill="#0f1e21"/><circle cx="300" cy="82" r="68" fill="#71898d"/><circle cx="300" cy="82" r="52" fill="#8da4a7"/>${Array.from({ length: 12 }, (_, i) => `<circle cx="${(300 + 60 * Math.cos((i * Math.PI) / 6)).toFixed(1)}" cy="${(82 + 60 * Math.sin((i * Math.PI) / 6)).toFixed(1)}" r="4" fill="#3b5054"/>`).join("")}<path d="M300 46v72M264 82h72M275 57l50 50M325 57l-50 50" stroke="#3b5054" stroke-width="6"/><circle cx="300" cy="82" r="13" fill="#d8b25a"/><rect y="152" width="600" height="18" fill="#0a1315"/>${[430, 474, 518].map((x) => `<path d="M${x} 152l6-14h34l6 14z" fill="#d8b25a"/><path d="M${x + 6} 138h34" stroke="#f5dc98" stroke-width="3"/>`).join("")}`),
  reizen: scene(`${moon(500, 44, 24)}${[[40, 130, 120], [180, 146, 150], [360, 134, 130], [520, 148, 120]].map(([x, y, w]) => `<g fill="#27464e"><ellipse cx="${x}" cy="${y}" rx="${w! / 1.5}" ry="26"/><circle cx="${x! - 24}" cy="${y! - 16}" r="26"/><circle cx="${x! + 22}" cy="${y! - 22}" r="32"/></g>`).join("")}<rect y="146" width="600" height="24" fill="#27464e"/>${place(ITEMS.vliegtuig3!, 150, 0, 1.45)}`, "#122a38"),
  smokkelen: scene(`${moon(90, 36, 15)}<rect y="112" width="600" height="58" fill="#0b1b20"/>${Array.from({ length: 16 }, (_, i) => `<path d="M${(i * 97) % 600} ${120 + ((i * 13) % 44)}h${20 + (i % 4) * 9}" stroke="#3d646c" stroke-width="2"/>`).join("")}<path d="M150 92h260l-26 38H184z" fill="#7a3326"/><path d="M150 92h260l-3 6H154z" fill="#d6cdb8"/><rect x="188" y="52" width="62" height="40" fill="#d6cdb8"/><rect x="196" y="60" width="18" height="13" fill="${LAMP}"/><rect x="222" y="60" width="18" height="13" fill="${LAMP}"/><path d="M219 52V22" stroke="#9db1ae" stroke-width="3"/>${glow(219, 22, 24, "#e8503a", 0.6)}<circle cx="219" cy="22" r="3" fill="#e8503a"/>${[[268, 66], [298, 66], [328, 66], [358, 66], [283, 40], [313, 40]].map(([x, y]) => `<rect x="${x}" y="${y}" width="27" height="25" fill="#8a6238"/><path d="M${x} ${y}l27 25M${x! + 27} ${y}l-27 25" stroke="#5e4022" stroke-width="2.5"/>`).join("")}${person(168, 94, 0.9)}<path d="M480 112v-22h120v22z" fill="#16292d"/>${lantern(520).replaceAll("150V58", "92V42").replaceAll("58h", "42h")}`, "#132a30"),
  rangen: scene(`${glow(300, 60, 170, "#e8c77a", 0.35)}<rect y="150" width="600" height="20" fill="#0a1315"/>${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${90 + i * 60}" y="${140 - i * 13}" width="60" height="${10 + i * 13}" fill="${i === 6 ? "#5a1f33" : "#27424a"}"/>${person(120 + i * 60, 141 - i * 13, 0.62 + i * 0.045, i === 6 ? "#e8c77a" : "#060c0d")}`).join("")}`),
  spelers: scene(`${skyline}${[120, 175, 235, 300, 362, 425, 482].map((x, i) => person(x, 156 + (i % 2) * 4, 1.15 + (i % 3) * 0.14)).join("")}${lantern(60)}${lantern(540)}${road}`),
} as const;
export type Scene = keyof typeof SCENES;

export const carArt = (id: string) => item(CARS[id] ?? "");
export const itemArt = (id: string) => item(ITEMS[id] ?? "");
export const allArt = () => ({ cars: Object.keys(CARS), items: Object.keys(ITEMS) });
