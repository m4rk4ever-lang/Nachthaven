import { BP, TUNING, type TuningPart } from "@/config/balance";
import { carModel } from "./cars";
import type { Rng } from "./random";

export interface RaceCar { modelId: string; damage: number; engine: number; tires: number; stickers: number }

export const tunePrice = (price: bigint, part: TuningPart, level: number) => {
  const cost = (price * BigInt(TUNING[part].priceBp) * BigInt(level + 1)) / BigInt(BP);
  return cost > 0n ? cost : 1n;
};
/** Snelheid: model, tuning en schade. */
export function carSpeed(car: RaceCar): number {
  const base = 40 + 22 * Math.log10(Number(carModel(car.modelId)?.price ?? 1n));
  const tuned = car.engine * TUNING.engine.speed + car.tires * TUNING.tires.speed + car.stickers * TUNING.stickers.speed;
  return Math.max(1, Math.round((base + tuned) * (1 - car.damage / 200)));
}
/** Kwadraat van de snelheid telt: een snellere auto wint vaker, maar nooit zeker. */
const weight = (speed: number) => speed * speed;
export const raceChanceBp = (mine: number, theirs: number) => Math.floor((BP * weight(mine)) / (weight(mine) + weight(theirs)));

/** Volgorde over de streep, geloot naar snelheid. Geeft indexen terug. */
export function finishOrder(speeds: number[], rng: Rng): number[] {
  const left = speeds.map((s, i) => ({ i, w: weight(s) }));
  const order: number[] = [];
  while (left.length > 0) {
    let roll = rng(left.reduce((sum, x) => sum + x.w, 0));
    const at = left.findIndex((x) => (roll -= x.w) < 0);
    order.push(left.splice(at, 1)[0]!.i);
  }
  return order;
}
