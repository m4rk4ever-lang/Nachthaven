import { describe, expect, it } from "vitest";
import { COOLDOWNS, CRIME, CRIMES, RANKS } from "@/config/balance";
import { crimeChanceBp, rollCrime } from "@/game/crime";
import { formatDateTime, formatDuration, formatMoney } from "@/game/format";
import { parseAmount } from "@/game/money";
import { between, betweenMoney, secureRng } from "@/game/random";
import { rankProgress } from "@/game/ranks";
import { dueRounds } from "@/game/rounds";

describe("rangen", () => {
  it("heeft 15 rangen met oplopende drempels en limieten", () => {
    expect(RANKS).toHaveLength(15);
    for (let i = 1; i < RANKS.length; i++) {
      expect(RANKS[i]!.points).toBeGreaterThan(RANKS[i - 1]!.points);
      expect(RANKS[i]!.drink).toBeGreaterThan(RANKS[i - 1]!.drink);
      expect(RANKS[i]!.drugs).toBeGreaterThanOrEqual(RANKS[i - 1]!.drugs);
    }
  });
  it("berekent rang en voortgang op de grens", () => {
    expect(rankProgress(0)).toMatchObject({ name: "Empty-Suit", next: "Delivery Boy", percent: 0 });
    expect(rankProgress(9)).toMatchObject({ name: "Empty-Suit", percent: 90 });
    expect(rankProgress(10)).toMatchObject({ name: "Delivery Boy", percent: 0 });
    expect(rankProgress(9_999_999)).toMatchObject({ name: "Godfather", next: null, percent: 100 });
  });
});

describe("misdaad", () => {
  const light = CRIMES[0];
  it("start op 40% en 10%, met een maximum van 85%", () => {
    expect(crimeChanceBp(light, { attempts: 0, successes: 0 })).toBe(4_000);
    expect(crimeChanceBp(CRIMES.at(-1)!, { attempts: 0, successes: 0 })).toBe(1_000);
    expect(crimeChanceBp(light, { attempts: 100_000, successes: 50_000 })).toBe(CRIME.maxChanceBp);
  });
  it("groeit bij winst sneller dan bij verlies", () => {
    expect(crimeChanceBp(light, { attempts: 1, successes: 1 })).toBe(4_050);
    expect(crimeChanceBp(light, { attempts: 1, successes: 0 })).toBe(4_020);
  });
  it("houdt zich over veel worpen aan kans, buit en straf", () => {
    let wins = 0;
    for (let i = 0; i < 20_000; i++) {
      const o = rollCrime(light, { attempts: 0, successes: 0 }, secureRng);
      if (o.success) {
        wins++;
        expect(o.reward >= light.reward.min && o.reward <= light.reward.max).toBe(true);
        expect(o.jailSeconds).toBe(0);
      } else {
        expect(o.reward).toBe(0n);
        if (o.jailSeconds) expect(o.jailSeconds >= 60 && o.jailSeconds <= 180).toBe(true);
      }
    }
    expect(wins / 20_000).toBeGreaterThan(0.38);
    expect(wins / 20_000).toBeLessThan(0.42);
  });
});

it("haalt beide grenzen van een bereik", () => {
  expect(between(() => 0, 60, 180)).toBe(60);
  expect(between((max) => max - 1, 60, 180)).toBe(180);
  expect(betweenMoney((max) => max - 1, 40n, 120n)).toBe(120n);
});

describe("bedragen lezen", () => {
  it.each([["1500", 1500n], ["1.500", 1500n], ["$ 1.500.000", 1500000n], [" 7 ", 7n]])("%s", (text, amount) => {
    expect(parseAmount(text)).toBe(amount);
  });
  it.each(["", "0", "-5", "1,5", "1.5", "1e9", "0x10", "abc", "15.00", "9999999999999999", "9".repeat(40)])("weigert %s", (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

describe("weergave", () => {
  it("toont Nederlandse tijd, ook in de zomer", () => {
    expect(formatDateTime(new Date("2026-01-05T12:00:00Z"))).toBe("05-01-2026 13:00");
    expect(formatDateTime(new Date("2026-07-05T12:00:00Z"))).toBe("05-07-2026 14:00");
  });
  it("toont geld en duur", () => {
    expect(formatMoney(1234567n)).toBe("$1.234.567");
    expect(formatMoney(-50n)).toBe("-$50");
    expect(formatDuration(89.2)).toBe("1:30");
    expect(formatDuration(5_400)).toBe("1:30:00");
  });
});

it("gebruikt de wachttijden uit de opdracht", () => {
  const { crime, stealCar, kidnap, pimp, shoot, heroicDungeon, highwayRobbery, organizedCrime, landownerRobbery, travel } = COOLDOWNS;
  const listed = [crime, stealCar, kidnap, pimp, shoot, heroicDungeon, highwayRobbery, organizedCrime, landownerRobbery, travel];
  expect(listed.map((c) => c.seconds)).toEqual([90, 300, 300, 300, 1800, 7200, 10800, 43200, 86400, 4500]);
});

describe("rondes", () => {
  const at = (time: string) => new Date(`2026-01-05T${time}Z`);
  it("begint bij de huidige ronde", () => {
    expect(dueRounds(null, at("12:07:00"), 300)).toEqual([at("12:05:00")]);
  });
  it("haalt gemiste rondes in en herhaalt niets", () => {
    expect(dueRounds(at("12:00:00"), at("12:15:00"), 300)).toEqual([at("12:05:00"), at("12:10:00"), at("12:15:00")]);
    expect(dueRounds(at("12:15:00"), at("12:19:59"), 300)).toEqual([]);
  });
});
