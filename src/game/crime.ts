import { CRIME, CRIMES, KIDNAPS, type CrimeConfig } from "@/config/balance";
import { between, betweenMoney, chance, type Rng } from "./random";

export interface CrimeExperience {
  attempts: number;
  successes: number;
}

export type CrimeKind = "crime" | "kidnap";
export const crimesOf = (kind: CrimeKind): readonly CrimeConfig[] => (kind === "kidnap" ? KIDNAPS : CRIMES);
export const findCrime = (id: string, kind: CrimeKind = "crime") => crimesOf(kind).find((crime) => crime.id === id);

export function crimeChanceBp(crime: CrimeConfig, exp: CrimeExperience): number {
  const failures = exp.attempts - exp.successes;
  const gained = exp.successes * CRIME.gainPerSuccessBp + failures * CRIME.gainPerFailureBp;
  return Math.min(CRIME.maxChanceBp, crime.startChanceBp + gained);
}

export interface CrimeOutcome {
  chanceBp: number;
  success: boolean;
  reward: bigint;
  rankPoints: number;
  /** 0 = niet naar de gevangenis. */
  jailSeconds: number;
}

export function rollCrime(crime: CrimeConfig, exp: CrimeExperience, rng: Rng): CrimeOutcome {
  const chanceBp = crimeChanceBp(crime, exp);
  if (chance(rng, chanceBp)) {
    const reward = betweenMoney(rng, crime.reward.min, crime.reward.max);
    return { chanceBp, success: true, reward, rankPoints: crime.rankPoints, jailSeconds: 0 };
  }
  const jailed = chance(rng, CRIME.jailChanceBp);
  const jailSeconds = jailed ? between(rng, CRIME.jailSeconds.min, CRIME.jailSeconds.max) : 0;
  return { chanceBp, success: false, reward: 0n, rankPoints: 0, jailSeconds };
}
