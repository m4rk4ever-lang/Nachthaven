import { BP, EXCHANGE, FIND_CHANCE_BP, LAND, MAP, MATERIALS, PROPERTIES } from "@/config/balance";
import { between, chance, type Rng } from "./random";

const HOUR = 3_600_000;
export const propertyOf = (id: string) => PROPERTIES.find((p) => p.id === id);
export const materialOf = (id: string) => MATERIALS.find((m) => m.id === id);

/** Voorwerp dat je bij een geslaagde misdaad vindt, meestal niets. */
export function findMaterial(rng: Rng): (typeof MATERIALS)[number] | null {
  if (!chance(rng, FIND_CHANCE_BP)) return null;
  let roll = rng(MATERIALS.reduce((sum, m) => sum + m.findWeight, 0));
  return MATERIALS.find((m) => (roll -= m.findWeight) < 0)!;
}

export const buildingOf = (level: number) => MAP.buildings[level] ?? MAP.buildings[0];
/** Opbrengst van een spot over hele uren. De rest van het uur blijft staan. */
export function spotIncome(building: number, settledAt: number, now: number) {
  const passed = Math.max(0, Math.floor((now - settledAt) / HOUR));
  return { income: BigInt(Math.min(passed, MAP.maxHours)) * buildingOf(building).income, settledAt: settledAt + passed * HOUR };
}
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const share = (mine: number, theirs: number) => (mine + 500) / (mine + theirs + 1_000);
/** Gelijke power geeft 50%. */
export const spotChanceBp = (mine: number, theirs: number) => clamp(Math.floor(BP * share(mine, theirs)), MAP.minChanceBp, MAP.maxChanceBp);

/** Wat er klaarstaat bij een landowner, met een maximum. */
export function landPending(pending: bigint, settledAt: number, now: number) {
  const passed = Math.max(0, Math.floor((now - settledAt) / HOUR));
  const max = LAND.incomePerHour * BigInt(LAND.maxHours);
  const total = pending + LAND.incomePerHour * BigInt(passed);
  return { pending: total > max ? max : total, settledAt: settledAt + passed * HOUR };
}
export const landChanceBp = (mine: number, theirs: number) =>
  clamp(Math.floor(LAND.robbery.baseChanceBp * 2 * share(mine, theirs)), LAND.robbery.minChanceBp, LAND.robbery.maxChanceBp);

/**
 * Afronden gebeurt op toeval. Altijd naar beneden afronden zou lage koersen langzaam laten wegzakken.
 * Volgende koers: even vaak omhoog als omlaag, gemiddeld zonder winst. `null` = failliet.
 */
export function nextPrice(price: number, swing: number, rng: Rng): number | null {
  const next = Math.floor((price * (BP + between(rng, -swing, swing)) + rng(BP)) / BP);
  return next < EXCHANGE.bankruptBelow ? null : Math.min(next, 1_000_000_000);
}
const fee = (amount: bigint) => (amount * BigInt(EXCHANGE.feeBp) + BigInt(BP) - 1n) / BigInt(BP);
export const buyCost = (price: number, quantity: number) => {
  const value = BigInt(price) * BigInt(quantity);
  return value + fee(value);
};
export const sellValue = (price: number, quantity: number) => {
  const value = BigInt(price) * BigInt(quantity);
  return value - fee(value);
};
