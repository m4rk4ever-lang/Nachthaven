import { COOLDOWNS, GOODS, PIMP, PLANES, RANKS } from "@/config/balance";
import { rankIndex } from "./ranks";

type Owned = (id: string) => number;

export const bestPlane = (owned: Owned) => PLANES.findLast((p) => owned(p.id) > 0);
export const travelSeconds = (owned: Owned) => bestPlane(owned)?.travelSeconds ?? COOLDOWNS.travel.seconds;

/** Hoeveel je van deze soort nog kunt meenemen. */
export function roomFor(kind: "drink" | "drugs", rankPoints: number, owned: Owned): number {
  const carried = GOODS.filter((g) => g.kind === kind).reduce((sum, g) => sum + owned(g.id), 0);
  return Math.max(0, RANKS[rankIndex(rankPoints)]![kind] - carried);
}

export const pimpLimit = (rankPoints: number) => (rankIndex(rankPoints) + 1) * PIMP.maxPerRank;
export const pimpPerAction = (attempts: number) =>
  Math.min(PIMP.maxPerAction, PIMP.startPerAction + Math.floor(attempts / PIMP.attemptsPerExtra));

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
