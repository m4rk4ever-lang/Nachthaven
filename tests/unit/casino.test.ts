import { describe, expect, it } from "vitest";
import { CASINO } from "@/config/balance";
import {
  dealBlackjack, drawFresh, finishPoker, handValue, highLowPays, moveBlackjack, playFruit, playHighLow, playKeno, playNumber, playPunto, playRoulette, playWar, pokerHand, rankOf, validKeno,
} from "@/game/casino";
import { battleChanceBp, divide, highwayChanceBp, organizedChanceBp } from "@/game/group";
import { carSpeed, finishOrder, raceChanceBp } from "@/game/race";
import { secureRng as rng } from "@/game/random";

const average = (play: () => number, n = 60_000) => {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += play();
  return sum / n;
};

describe("casino", () => {
  it("nummerspel betaalt 9x en roulette 36x, inclusief inzet", () => {
    expect(playNumber(1, () => 0).pays).toBe(900);
    expect(playNumber(2, () => 0).pays).toBe(0);
    expect(playRoulette("0", () => 0).pays).toBe(3_600);
    expect(playRoulette("even", () => 0).pays).toBe(0); // de nul verliest
    expect(playRoulette("rood", () => 1).pays).toBe(200);
  });

  // De verwachte uitbetaling moet onder de inzet blijven, anders is het een geldmachine.
  it.each<[string, () => number]>([
    ["nummerspel", () => playNumber(3, rng).pays],
    ["roulette", () => playRoulette("zwart", rng).pays],
    ["fruitmachine", () => playFruit(rng).pays],
    ["punto banco", () => playPunto("bank", rng).pays],
    ["card war", () => playWar(rng).pays],
    ["hoger lager", () => { const c = rng(52); return playHighLow(c, rankOf(c) < 6 ? "hoger" : "lager", rng).pays; }],
    ["blackjack", () => {
      const h = dealBlackjack(rng);
      let o = moveBlackjack(h, "deal", rng);
      while (!o) o = moveBlackjack(h, handValue(h.player) < (handValue([h.dealer[0]!]) >= 7 ? 17 : 13) ? "hit" : "stand", rng);
      return o.pays;
    }],
  ])("%s: het huis heeft voordeel", (_name, play) => {
    const rtp = average(play);
    expect(rtp).toBeGreaterThan(80);
    expect(rtp).toBeLessThan(100);
  });

  it("keno: exacte kansberekening geeft minder dan de inzet terug", () => {
    const choose = (n: number, k: number): number => (k === 0 ? 1 : (n * choose(n - 1, k - 1)) / k);
    const rtp = CASINO.keno.pays.reduce<number>((sum, pay, hits) => sum + (pay * choose(20, hits) * choose(60, 5 - hits)) / choose(80, 5), 0);
    expect(rtp).toBeGreaterThan(0.85);
    expect(rtp).toBeLessThan(0.97);
    expect(playKeno([1, 2, 3, 4, 5], () => 0).pays).toBe(80_000);
    expect(validKeno([1, 1, 2, 3, 4])).toBe(false);
    expect(validKeno([1, 2, 3, 4, 81])).toBe(false);
  });

  it("geen uitbetaling is hoger dan `top`, want daar rekent de eigenaar op", () => {
    for (let c = 0; c < 13; c++) for (const g of ["hoger", "lager"] as const) expect(highLowPays(c, g)).toBeLessThanOrEqual(CASINO.games.highlow.top * 100);
    expect(Math.max(...CASINO.fruit.map((f) => f.three))).toBeLessThanOrEqual(CASINO.games.fruit.top);
    expect(Math.max(...CASINO.keno.pays)).toBeLessThanOrEqual(CASINO.games.keno.top);
  });

  it("herkent pokerhanden", () => {
    const hand = (ranks: number[], suits = [0, 1, 2, 3, 0]) => pokerHand(ranks.map((r, i) => r + 13 * suits[i]!))?.name ?? "Niets";
    const one = [0, 0, 0, 0, 0];
    expect(hand([8, 9, 10, 11, 12], one)).toBe("Royal flush");
    expect(hand([0, 1, 2, 3, 12], one)).toBe("Straight flush");
    expect(hand([5, 5, 5, 5, 1])).toBe("Vier gelijke");
    expect(hand([5, 5, 5, 1, 1])).toBe("Full house");
    expect(hand([0, 1, 2, 3, 12])).toBe("Straat");
    expect(hand([5, 5, 2, 2, 1])).toBe("Twee paar");
    expect(hand([9, 9, 2, 3, 1])).toBe("Paar boeren of hoger");
    expect(hand([8, 8, 2, 3, 1])).toBe("Niets");
    const cards = drawFresh([], 5, rng);
    const after = finishPoker(cards, [0, 2], rng).cards!;
    expect([after[0], after[2]]).toEqual([cards[0], cards[2]]);
    expect(new Set([...cards, ...after]).size).toBe(8); // geen dubbele kaarten
  });
});

it("groepskansen en verdeling", () => {
  expect(organizedChanceBp(2, 200, "machine", 1)).toBeLessThanOrEqual(8_500);
  expect(organizedChanceBp(1, 1, "watch", 0)).toBeGreaterThan(4_000);
  expect(highwayChanceBp(100, 1)).toBe(7_500);
  expect(battleChanceBp(1_000_000, 0)).toBe(8_000);
  expect(divide(101n, [40, 20, 20, 20]).reduce((a, b) => a + b)).toBe(101n);
});

it("races: tunen maakt sneller, schade langzamer, iedereen finisht één keer", () => {
  const car = { modelId: "polder", damage: 0, engine: 0, tires: 0, stickers: 0 };
  expect(carSpeed({ ...car, engine: 5 })).toBeGreaterThan(carSpeed(car));
  expect(carSpeed({ ...car, damage: 80 })).toBeLessThan(carSpeed(car));
  expect(raceChanceBp(100, 100)).toBe(5_000);
  expect(finishOrder([100, 90, 80, 70], rng).sort()).toEqual([0, 1, 2, 3]);
});
