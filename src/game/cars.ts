import { BP, CAR_THEFT, CAR_TRADE, CARS, CRIME, TOOLS } from "@/config/balance";
import type { CrimeExperience } from "./crime";
import { between, chance, type Rng } from "./random";

export const carModel = (id: string) => CARS.find((c) => c.id === id);
export const bestTool = (owned: (id: string) => number) => TOOLS.findLast((t) => owned(t.id) > 0);

export function theftChanceBp(exp: CrimeExperience, toolBonusBp: number): number {
  const gained = exp.successes * CRIME.gainPerSuccessBp + (exp.attempts - exp.successes) * CRIME.gainPerFailureBp;
  return Math.min(CRIME.maxChanceBp, CAR_THEFT.startChanceBp + toolBonusBp + gained);
}

export function rollTheft(chanceBp: number, rng: Rng) {
  if (!chance(rng, chanceBp)) {
    const toolBreaks = chance(rng, CAR_THEFT.toolBreaksBp);
    const jailed = chance(rng, CRIME.jailChanceBp);
    return { success: false as const, toolBreaks, jailSeconds: jailed ? between(rng, CRIME.jailSeconds.min, CRIME.jailSeconds.max) : 0 };
  }
  let roll = rng(CARS.reduce((sum, c) => sum + c.weight, 0));
  const model = CARS.find((c) => (roll -= c.weight) < 0)!;
  return { success: true as const, model, damage: between(rng, CAR_THEFT.damage.min, CAR_THEFT.damage.max) };
}

const part = (amount: bigint, bp: number) => (amount * BigInt(bp)) / BigInt(BP);
const lost = (price: bigint, damage: number) => (price * BigInt(damage)) / 100n;

/** Naar beneden afgerond. */
export const sellPrice = (price: bigint, damage: number) => part(price - lost(price, damage), CAR_TRADE.sellBp);
/** Minimaal $1, zodat repareren nooit gratis is. */
export const repairPrice = (price: bigint, damage: number) => {
  const cost = part(lost(price, damage), CAR_TRADE.repairBp);
  return cost > 0n ? cost : 1n;
};
