import { ATTACK, BOUNTY, BP, GUARDS, HOMES, HOSPITAL, MURDER, PLAYER_TYPES, POLICE, PROTECTION, RANKS } from "@/config/balance";
import { rankIndex } from "./ranks";

type PlayerType = keyof typeof PLAYER_TYPES;
const part = (amount: bigint, bp: number) => (amount * BigInt(bp)) / BigInt(BP);

export const weaponPrice = (price: bigint, type: PlayerType) => price - part(price, PLAYER_TYPES[type].weaponDiscountBp);
export const weaponPower = (power: number, type: PlayerType) => Math.floor((power * (BP + PLAYER_TYPES[type].weaponPowerBonusBp)) / BP);

/** Alleen spelers met minder power zijn aan te vallen, dus de kans is altijd meer dan 50%. */
export function attackChanceBp(mine: number, theirs: number): number {
  const lead = Math.max(0, mine - theirs) / Math.max(1, mine + theirs);
  return ATTACK.baseChanceBp + Math.floor(lead * (ATTACK.maxChanceBp - ATTACK.baseChanceBp));
}
export const lootOf = (cash: bigint, shareBp: number) => part(cash, shareBp);
export const protectionSeconds = (spots: number) => (spots > PROTECTION.manySpots ? PROTECTION.secondsManySpots : PROTECTION.seconds);

export const homeOf = (id: string) => HOMES.find((h) => h.id === id) ?? HOMES[0];
export interface Defense { rankPoints: number; home: string; guards: number; health: number }

/** 1 bij gelijke of minder power, oplopend tot maxPowerFactor als het doelwit veel sterker is. */
export const powerFactor = (target: number, shooter: number) =>
  Math.min(MURDER.maxPowerFactor, Math.max(1, (target + MURDER.powerBase) / (shooter + MURDER.powerBase)));

/** basis per rang x woning x lijfwachten x powerverschil / moordervaring, en minder als het doelwit al gewond is. */
export function bulletsNeeded(target: Defense & { power: number }, shooter: { murderBp: number; power: number }): number {
  const base = MURDER.baseBullets[rankIndex(target.rankPoints)]!;
  const home = homeOf(target.home).factorBp / BP;
  const guards = 1 + (target.guards * GUARDS.factorBp) / BP;
  const experience = 1 + Math.min(shooter.murderBp, MURDER.maxExperienceBp) / BP;
  return Math.max(1, Math.ceil((base * home * guards * powerFactor(target.power, shooter.power) * (target.health / 100)) / experience));
}

/** Te weinig kogels verwonden het doelwit. Alleen genoeg kogels zijn dodelijk. */
export function woundedHealth(health: number, bullets: number, needed: number): number {
  return Math.max(1, health - Math.floor((health * bullets) / needed));
}

/** Eerst het testament, daarna de verdeling van de rest. Alles samen is precies cash + bank. */
export function divideEstate(cash: bigint, bank: bigint, hasHeir: boolean) {
  const heir = hasHeir ? part(bank, MURDER.heirShareBp) : 0n;
  const killer = part(cash + bank - heir, MURDER.killerShareBp);
  return { heir, killer, lost: cash + bank - heir - killer };
}

export const rankAllowsMurder = (mine: number, theirs: number) => rankIndex(theirs) - rankIndex(mine) <= MURDER.maxRanksAhead;
export const murderPointsFor = (rankPoints: number) => RANKS[rankIndex(rankPoints)]!.murderPoints;
export const policeChanceBp = (murderBp: number) => POLICE.chanceBp + Math.floor(Math.min(murderBp, MURDER.maxExperienceBp) / 2);
export const healPrice = (health: number) => BigInt(100 - health) * HOSPITAL.pricePerPoint;
export const bountyCost = (amount: bigint, anonymous: boolean) => amount + (anonymous ? part(amount, BOUNTY.anonymousExtraBp) : 0n);
