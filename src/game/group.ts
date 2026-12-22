import { BATTLE, BP, DUNGEON, GROUP_CAR_VALUE, HIGHWAY, ORGANIZED, type LobbyKindId, type LobbyRole } from "@/config/balance";
import { chance, type Rng } from "./random";

/** 0 tot 1: hoe nuttig is deze auto voor de vlucht? Schade telt mee. */
export function carQuality(price: bigint, damage: number): number {
  const value = Number((price * BigInt(100 - damage)) / 100n);
  return Math.min(1, value / Number(GROUP_CAR_VALUE));
}
export const organizedChanceBp = (rifles: number, bullets: number, tool: keyof typeof ORGANIZED.tools, car: number) =>
  Math.min(
    ORGANIZED.maxChanceBp,
    Math.floor(
      ORGANIZED.baseChanceBp + rifles * ORGANIZED.chancePerRifleBp + (bullets / ORGANIZED.bullets.max) * ORGANIZED.chanceForBulletsBp + ORGANIZED.tools[tool].chanceBp + car * ORGANIZED.chanceForCarBp,
    ),
  );
export const highwayChanceBp = (bullets: number, car: number) =>
  Math.min(HIGHWAY.maxChanceBp, Math.floor(HIGHWAY.baseChanceBp + (bullets / HIGHWAY.bullets.max) * HIGHWAY.chanceForBulletsBp + car * HIGHWAY.chanceForCarBp));

/** Verdeelt in procenten. De afrondingsrest gaat naar de eerste, dus er gaat niets verloren. */
export function divide(total: bigint, percents: number[]): bigint[] {
  const parts = percents.map((p) => (total * BigInt(p)) / 100n);
  parts[0]! += total - parts.reduce((a, b) => a + b, 0n);
  return parts;
}

/** Kracht van de groep: kogels plus een deel van de power. */
export const dungeonStrength = (fighters: { bullets: number; power: number }[]) => fighters.reduce((sum, f) => sum + f.bullets + Math.floor(f.power / 4), 0);
export const bossChanceBp = (strength: number, boss: number) => Math.min(DUNGEON.maxChanceBp, Math.floor((BP * strength) / (strength + DUNGEON.bosses[boss]!.strength)));
export function runDungeon(strength: number, rng: Rng) {
  let beaten = 0;
  let reward = 0n;
  for (const [i, boss] of DUNGEON.bosses.entries()) {
    if (!chance(rng, bossChanceBp(strength, i))) break;
    beaten++;
    if (chance(rng, boss.rewardChanceBp)) reward += boss.reward;
  }
  return { beaten, reward };
}

export function battleChanceBp(mine: number, theirs: number): number {
  const share = Math.floor((BP * (mine + 100)) / (mine + theirs + 200));
  return Math.min(BATTLE.maxChanceBp, Math.max(BATTLE.minChanceBp, share));
}

/** Geld dat een deelnemer minimaal nodig heeft, met wat ruimte voor kogels of een auto. */
export function minimumFunds(kind: LobbyKindId, role: LobbyRole, stake: bigint): bigint {
  const extra = 3_000n;
  if (kind === "HIGHWAY") return extra + (role === "LEADER" ? HIGHWAY.weaponPrice : 0n);
  if (kind !== "ORGANIZED") return extra + stake;
  return extra + { LEADER: ORGANIZED.leaderCost, WEAPONS: ORGANIZED.rifle.price, CODE: ORGANIZED.tools.watch.price, DRIVER: 0n, FIGHTER: 0n, RACER: 0n }[role];
}
