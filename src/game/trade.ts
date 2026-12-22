import { COOLDOWNS, GOODS, LAND, PIMP, PLANES, RANKS } from "@/config/balance";
import { rankIndex } from "./ranks";

type Owned = (id: string) => number;

export const bestPlane = (owned: Owned) => PLANES.findLast((p) => owned(p.id) > 0);
export const travelSeconds = (owned: Owned) => (owned(LAND.jet.id) > 0 ? LAND.jet.travelSeconds : undefined) ?? bestPlane(owned)?.travelSeconds ?? COOLDOWNS.travel.seconds;

/** Hoeveel je van deze soort nog kunt meenemen. */
export function roomFor(kind: "drink" | "drugs", rankPoints: number, owned: Owned): number {
  const carried = GOODS.filter((g) => g.kind === kind).reduce((sum, g) => sum + owned(g.id), 0);
  return Math.max(0, RANKS[rankIndex(rankPoints)]![kind] - carried);
}

export const pimpLimit = (rankPoints: number) => PIMP.maxPerRank[rankIndex(rankPoints)]!;
/** Hoe hoger je rang, hoe meer personen per keer. Bij Godfather 20 tot 40. */
export function pimpPerAction(rankPoints: number) {
  const max = Math.round(PIMP.startPerAction + ((PIMP.maxPerAction - PIMP.startPerAction) * rankIndex(rankPoints)) / (RANKS.length - 1));
  return { min: Math.ceil(max / 2), max };
}

const HOUR = 3_600_000;
/** Inkomen over hele uren. De rest van het uur blijft staan. */
export function pimpIncome(street: number, windows: number, settledAt: number, now: number) {
  const passed = Math.max(0, Math.floor((now - settledAt) / HOUR));
  const hours = BigInt(Math.min(passed, PIMP.maxHours));
  return {
    income: hours * (BigInt(street) * PIMP.streetIncome + BigInt(windows) * PIMP.windowIncome),
    cost: hours * BigInt(windows) * PIMP.windowCost,
    settledAt: settledAt + passed * HOUR,
  };
}
