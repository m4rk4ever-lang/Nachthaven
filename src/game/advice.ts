import { HOMES, MAP, PIMP, PLANES, PROPERTIES, PROPERTY, RANKS } from "@/config/balance";
import { formatMoney, formatNumber } from "./format";
import { rankIndex } from "./ranks";
import { pimpLimit } from "./trade";

export interface Position {
  rankPoints: number;
  cash: bigint;
  bank: bigint;
  street: number;
  windows: number;
  /** Uurloon van de familie. Leeg = geen familie. */
  wage: bigint | null;
  power: number;
  home: string;
  owned: (id: string) => number;
  /** Spots en land, per uur. */
  estate: bigint;
  spots: number;
  properties: number;
}

export const passiveIncome = (p: Position) => {
  const pimp = BigInt(p.street) * PIMP.streetIncome + BigInt(p.windows) * (PIMP.windowIncome - PIMP.windowCost);
  return { pimp, wage: p.wage ?? 0n, estate: p.estate, total: pimp + (p.wage ?? 0n) + p.estate };
};

/** De nuttigste volgende stappen om te groeien. `path` hoort bij het menu. */
export function nextSteps(p: Position): { text: string; path: string }[] {
  const steps: { text: string; path: string }[] = [];
  const add = (when: boolean, path: string, text: string) => void (when && steps.push({ path, text }));
  const room = pimpLimit(p.rankPoints) - p.street - p.windows;
  const plane = PLANES.find((x) => p.owned(x.id) === 0);
  const total = p.cash + p.bank;
  add(p.cash > 10_000n && p.cash > p.bank, "bank", `Zet je ${formatMoney(p.cash)} contant op de bank. Aanvallers stelen alleen contant geld.`);
  add(room > 0, "pimpen", `Pimp verder: je rang laat nog ${formatNumber(room)} personen toe. Dat is vast inkomen per uur.`);
  add(p.street > 0, "pimpen", `Zet je ${formatNumber(p.street)} personen van de straat achter het raam. Dat levert ${formatMoney(PIMP.windowIncome - PIMP.windowCost - PIMP.streetIncome)} per uur per persoon meer op.`);
  add(p.properties === 0 && total >= PROPERTIES[0].price * 2n, "eigendommen", `Koop een ${PROPERTIES[0].name.toLowerCase()}. Je upgradet hem elke ${PROPERTY.upgradeHours} uur en verkoopt hem op level ${PROPERTY.maxLevel} met winst.`);
  add(p.spots < 5 && total >= (MAP.price + MAP.buildings[1].price) * 2n, "plattegrond", "Koop een spot op de plattegrond en zet er een gebouw op. Dat is vast inkomen per uur.");
  add(p.wage === null, "families", "Ga bij een familie. Die betaalt uurloon en kan auto's omzetten in kogels.");
  add(p.owned("schroevendraaier") + p.owned("lockpicks") + p.owned("zender") === 0, "winkel", "Koop gereedschap, dan kun je auto's stelen en verkopen.");
  add(p.home === "geen" && total >= HOMES[1].price, "veiligheid", "Koop een woning. Ga je dood, dan verlies je bijna alles.");
  add(plane !== undefined && total >= plane.price * 2n, "winkel", `Koop ${plane?.name.toLowerCase()}: je reist dan elke ${(plane?.travelSeconds ?? 0) / 60} minuten en smokkelt vaker.`);
  add(p.power === 0, "winkel", "Koop wapens. Met meer power dan een ander kun je hem beroven.");
  add(rankIndex(p.rankPoints) < RANKS.length - 1, "gijzelen", "Stijg in rang met gijzelen. Een hogere rang verruimt je limieten bij pimpen en smokkelen.");
  return steps.slice(0, 3);
}
