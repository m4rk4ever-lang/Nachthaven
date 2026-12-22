import { describe, expect, it } from "vitest";
import { allArt } from "@/art";
import { CARS, CRIMES, GOODS, KIDNAPS, PLANES, TOOLS } from "@/config/balance";
import { LAND, MAP, MATERIALS, PROPERTIES } from "@/config/balance";
import { repairPrice, sellPrice, theftChanceBp } from "@/game/cars";
import { breakoutExperience, breakoutRank, buyoutPrice } from "@/game/jail";
import { pimpIncome, pimpPerAction, roomFor, travelSeconds } from "@/game/trade";

const none = () => 0;
const own = (...ids: string[]) => (id: string) => (ids.includes(id) ? 1 : 0);

it("reistijden volgen de opdracht: 75, 60, 50, 40 en 30 minuten", () => {
  expect(travelSeconds(none) / 60).toBe(75);
  expect(PLANES.map((p) => travelSeconds(own(p.id)) / 60)).toEqual([60, 50, 40, 30]);
  expect(travelSeconds(own("vliegtuig1", "vliegtuig3")) / 60).toBe(40);
});

it("uitbreekervaring daalt 0,25 procentpunt per 5 minuten, nooit onder nul", () => {
  expect(breakoutExperience(200, 0, 299_000)).toBe(200);
  expect(breakoutExperience(200, 0, 300_000)).toBe(175);
  expect(breakoutExperience(200, 0, 86_400_000)).toBe(0);
  expect(breakoutRank(0)).toBe(1);
  expect(breakoutRank(9_999)).toBe(7);
  expect(buyoutPrice(60)).toBe(3_000n);
});

it("pimpen: $15 op straat, $40 min $20 achter het raam, per heel uur", () => {
  const H = 3_600_000;
  expect(pimpIncome(10, 5, 0, H - 1)).toEqual({ income: 0n, cost: 0n, settledAt: 0 });
  expect(pimpIncome(10, 5, 0, 2.5 * H)).toEqual({ income: 700n, cost: 200n, settledAt: 2 * H });
  expect(pimpIncome(1, 0, 0, 100 * H)).toMatchObject({ income: 360n, settledAt: 100 * H });
  expect(pimpPerAction(0)).toEqual({ min: 3, max: 5 });
  expect(pimpPerAction(23_000)).toEqual({ min: 20, max: 40 });
});

it("meenemen: limiet per rang, over alle soorten samen", () => {
  expect(roomFor("drink", 0, none)).toBe(1);
  expect(roomFor("drugs", 0, none)).toBe(0);
  expect(roomFor("drink", 23_000, (id) => (id === "bier" ? 30 : id === "wijn" ? 15 : 0))).toBe(25);
});

describe("auto's", () => {
  it("verkoop, reparatie en kans", () => {
    expect(sellPrice(1_000n, 0)).toBe(750n);
    expect(sellPrice(1_000n, 40)).toBe(450n);
    expect(repairPrice(1_000n, 40)).toBe(240n);
    expect(repairPrice(1n, 1)).toBe(1n);
    expect(theftChanceBp({ attempts: 0, successes: 0 }, 800)).toBe(3_300);
  });
  it("kopen in de showroom en verkopen levert nooit winst op", () => {
    for (const c of CARS) expect(sellPrice(c.price, 0) < c.price).toBe(true);
  });
});

it("alles wat je kunt kopen of kiezen heeft een afbeelding", () => {
  const art = allArt();
  expect(art.cars).toEqual(expect.arrayContaining(CARS.map((c) => c.id)));
  expect(art.items).toEqual(expect.arrayContaining([...TOOLS, ...PLANES, ...GOODS, ...CRIMES, ...KIDNAPS].map((x) => x.id)));
});

it("elk eigendom, voorwerp en gebouw heeft een afbeelding", () => {
  expect(allArt().items).toEqual(expect.arrayContaining([...PROPERTIES, ...MATERIALS, ...MAP.buildings, LAND.jet].map((x) => x.id)));
});
