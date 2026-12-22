import {
  BP, BUILDINGS, CRUSHER, FAMILY, FAMILY_RIGHTS, FAMILY_ROLES, FAMILY_WAR, type BuildingId, type FamilyRight, type FamilyRoleId, type PLAYER_TYPES,
} from "@/config/balance";

export type Buildings = Record<BuildingId, number>;
export type Stock = Buildings & { energy: number };

export const may = (role: FamilyRoleId, right: FamilyRight) => (FAMILY_RIGHTS[right].roles as readonly FamilyRoleId[]).includes(role);
/** Staat `mine` hoger dan `theirs`? */
export const outranks = (mine: FamilyRoleId, theirs: FamilyRoleId) => FAMILY_ROLES.indexOf(mine) < FAMILY_ROLES.indexOf(theirs);
export const maxMembers = (houses: number) => houses * FAMILY.membersPerHouse;

export function energyPerHour(b: Buildings): number {
  const total = b.houses + b.shares + b.labs + b.coffeeshops + b.crusher;
  return FAMILY.energyBase + Math.floor(total / FAMILY.buildingsPerEnergy);
}
export const incomePerHour = (b: Buildings) => BigInt(b.labs) * BUILDINGS.labs.income + BigInt(b.coffeeshops) * BUILDINGS.coffeeshops.income;

/** Loon per lid. Alleen als de bank alles kan betalen. */
export function wagePerMember(shares: number, wagePerShare: bigint, members: number): bigint {
  return members > 0 ? (BigInt(shares) * wagePerShare) / BigInt(members) : 0n;
}

/** Familiegeld per type: politie naar de bank, drugsdealer deels contant. */
export function splitFamilyMoney(amount: bigint, type: keyof typeof PLAYER_TYPES) {
  const cash = (amount * BigInt(FAMILY.cashShareBp[type])) / BigInt(BP);
  return { cash, bank: amount - cash };
}

/** Verdeelt kogels over muren, huizen, aandelen en energie, in die volgorde. Kogels die niets meer raken zijn verspild. */
export function warDamage(stock: Stock, bullets: number) {
  const left = { ...stock };
  const lost = { walls: 0, houses: 0, shares: 0, energy: 0 };
  let rest = bullets;
  for (const part of FAMILY_WAR.order) {
    const hit = Math.min(left[part], Math.floor(rest / FAMILY_WAR.bulletsPer[part]));
    left[part] -= hit;
    lost[part] = hit;
    rest -= hit * FAMILY_WAR.bulletsPer[part];
    if (left[part] > 0) break;
  }
  return { left, lost, fallen: FAMILY_WAR.order.every((part) => left[part] === 0) };
}
const NAMES = { walls: ["muur", "muren"], houses: ["huis", "huizen"], shares: ["aandeel", "aandelen"], energy: ["energie", "energie"] } as const;
export function describeDamage(lost: ReturnType<typeof warDamage>["lost"]): string {
  const parts = FAMILY_WAR.order.filter((p) => lost[p] > 0).map((p) => `${lost[p]} ${NAMES[p][lost[p] === 1 ? 0 : 1]}`);
  return parts.join(", ") || "geen schade";
}

export const crusherCapacity = (level: number) => level * CRUSHER.carsPerLevel;
export const bulletsForCar = (price: bigint, damage: number) => Number((price * BigInt(100 - damage)) / 100n / CRUSHER.valuePerBullet);
