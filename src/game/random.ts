import { randomInt } from "node:crypto";
import { BP } from "@/config/balance";

/** Geeft een geheel getal van 0 tot (niet tot en met) max. */
export type Rng = (max: number) => number;

/** Cryptografisch veilig. De enige generator die het spel in productie gebruikt. */
export const secureRng: Rng = (max) => randomInt(max);

export function chance(rng: Rng, basisPoints: number): boolean {
  return rng(BP) < basisPoints;
}

/** Geheel getal van min tot en met max. */
export function between(rng: Rng, min: number, max: number): number {
  return min + rng(max - min + 1);
}

export function betweenMoney(rng: Rng, min: bigint, max: bigint): bigint {
  return min + BigInt(rng(Number(max - min) + 1));
}
