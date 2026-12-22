import { JAIL } from "@/config/balance";

/** Ervaring op dit moment: daalt per hele periode van 5 minuten. */
export function breakoutExperience(bp: number, since: number | null, now: number): number {
  if (since === null) return 0;
  const steps = Math.max(0, Math.floor((now - since) / (JAIL.decaySeconds * 1_000)));
  return Math.max(0, bp - steps * JAIL.decayBp);
}
export const breakoutChanceBp = (exp: number) => Math.min(JAIL.breakoutMaxBp, JAIL.breakoutStartBp + exp);
/** 1 tot en met 7. */
export const breakoutRank = (exp: number) => JAIL.ranksBp.filter((min) => exp >= min).length;
export const buyoutPrice = (secondsLeft: number) => BigInt(Math.max(1, Math.ceil(secondsLeft))) * JAIL.buyoutPerSecond;
