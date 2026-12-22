import { expect, it } from "vitest";
import { allArt } from "@/art";
import { DEFENSES, HOMES, MURDER, RANKS, WEAPONS } from "@/config/balance";
import {
  attackChanceBp, bountyCost, bulletsNeeded, divideEstate, protectionSeconds, rankAllowsMurder, weaponPower, weaponPrice, woundedHealth,
} from "@/game/combat";

it("typevoordelen: drugsdealer 5% korting, wetenschapper 5% meer power", () => {
  expect(weaponPrice(1_000n, "DEALER")).toBe(950n);
  expect(weaponPrice(1_000n, "POLICE")).toBe(1_000n);
  expect(weaponPower(100, "SCIENTIST")).toBe(105);
  expect(weaponPower(100, "DEALER")).toBe(100);
});

it("bescherming: 30 minuten, 45 bij meer dan 5 spots", () => {
  expect([0, 5, 6].map((s) => protectionSeconds(s) / 60)).toEqual([30, 30, 45]);
});

it("kogels: basis x woning x lijfwachten / moordervaring", () => {
  const target = { rankPoints: 0, home: "geen", guards: 0, health: 100, power: 0 };
  const novice = { murderBp: 0, power: 0 };
  const expert = { murderBp: 10_000, power: 0 };
  expect(MURDER.baseBullets).toHaveLength(RANKS.length);
  expect(bulletsNeeded(target, novice)).toBe(50);
  expect(bulletsNeeded({ ...target, home: "landhuis", guards: 10 }, novice)).toBe(375);
  expect(bulletsNeeded({ ...target, home: "landhuis", guards: 10 }, expert)).toBe(188);
  expect(bulletsNeeded({ ...target, health: 1 }, expert)).toBe(1);
  // Meer power dan de schutter maakt je tot 5x zo moeilijk te vermoorden.
  expect(bulletsNeeded({ ...target, power: 1_000 }, novice)).toBe(100);
  expect(bulletsNeeded({ ...target, power: 1_000_000 }, novice)).toBe(250);
  expect(bulletsNeeded(target, { murderBp: 0, power: 1_000_000 })).toBe(50);
  expect(woundedHealth(100, 49, 50)).toBe(2);
  expect(woundedHealth(1, 1, 50)).toBe(1);
});

it("nalatenschap: eerst testament, daarna 80%, en nooit nieuw geld", () => {
  expect(divideEstate(200_000n, 1_000_000n, true)).toEqual({ heir: 150_000n, killer: 840_000n, lost: 210_000n });
  for (let i = 0n; i < 500n; i++) {
    const { heir, killer, lost } = divideEstate(i * 7n, i * 13n + 1n, i % 2n === 0n);
    expect(heir + killer + lost).toBe(i * 20n + 1n);
    expect(heir >= 0n && killer >= 0n && lost >= 0n).toBe(true);
  }
});

it("doelwit mag hooguit één rang hoger staan", () => {
  expect(rankAllowsMurder(0, RANKS[1].points)).toBe(true);
  expect(rankAllowsMurder(0, RANKS[2].points)).toBe(false);
  expect(rankAllowsMurder(RANKS[14].points, 0)).toBe(true);
});

it("kans en premiekosten", () => {
  expect(attackChanceBp(1, 0)).toBe(9_000);
  expect(attackChanceBp(101, 100)).toBeGreaterThanOrEqual(5_000);
  expect(bountyCost(10_000n, true)).toBe(12_500n);
  expect(bountyCost(10_000n, false)).toBe(10_000n);
});

it("elk wapen, elke verdediging en elke woning heeft een afbeelding", () => {
  expect(allArt().items).toEqual(expect.arrayContaining([...WEAPONS, ...DEFENSES, ...HOMES].map((x) => x.id)));
});
