import { CASINO } from "@/config/balance";
import type { Rng } from "./random";

/** Kaart 0 tot en met 51. Waarde 0 = twee, 12 = aas. */
export type Card = number;
export const rankOf = (c: Card) => c % 13;
export const suitOf = (c: Card) => Math.floor(c / 13);
const RANK_TEXT = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "B", "V", "H", "A"];
const SUIT_TEXT = ["♠", "♥", "♦", "♣"];
export const cardText = (c: Card) => `${RANK_TEXT[rankOf(c)]}${SUIT_TEXT[suitOf(c)]}`;
export const isRed = (c: Card) => suitOf(c) === 1 || suitOf(c) === 2;
const draw = (rng: Rng): Card => rng(52);

/** Uitbetaling in honderdsten van de inzet, inclusief de inzet zelf. 200 = verdubbeld. */
export interface Outcome { pays: number; text: string; cards?: Card[]; numbers?: number[] }
export const payout = (bet: bigint, pays: number) => (bet * BigInt(pays)) / 100n;

// --- Spellen in één keer -----------------------------------------------------

export function playNumber(pick: number, rng: Rng): Outcome {
  const n = 1 + rng(10);
  return { pays: n === pick ? 900 : 0, text: `Het nummer is ${n}.` };
}

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const ROULETTE_BETS = ["rood", "zwart", "even", "oneven", "laag", "hoog"] as const;
export const rouletteColor = (n: number) => (n === 0 ? "groen" : RED.has(n) ? "rood" : "zwart");
/** `pick` is 0 tot en met 36, of een van ROULETTE_BETS. Eén nul. */
export function playRoulette(pick: string, rng: Rng): Outcome {
  const n = rng(37);
  const color = rouletteColor(n);
  const won =
    pick === String(n) ? 3_600
    : n > 0 && (pick === color || (pick === "even" && n % 2 === 0) || (pick === "oneven" && n % 2 === 1) || (pick === "laag" && n <= 18) || (pick === "hoog" && n > 18)) ? 200
    : 0;
  return { pays: won, text: `De bal valt op ${n}, ${color}.` };
}

export type Fruit = (typeof CASINO.fruit)[number]["id"];
export function playFruit(rng: Rng): Outcome & { reels: Fruit[] } {
  const total = CASINO.fruit.reduce((sum, f) => sum + f.weight, 0);
  const spin = () => {
    let roll = rng(total);
    return CASINO.fruit.find((f) => (roll -= f.weight) < 0)!;
  };
  const reels = [spin(), spin(), spin()];
  const same = reels.every((r) => r.id === reels[0]!.id);
  const cherries = reels.filter((r) => r.id === "kers").length;
  const times = same ? reels[0]!.three : cherries === 2 ? CASINO.fruitTwoCherries : 0;
  return { pays: times * 100, reels: reels.map((r) => r.id), text: `${reels.map((r) => r.id).join(", ")}.` };
}

const baccarat = (c: Card) => (rankOf(c) === 12 ? 1 : rankOf(c) >= 8 ? 0 : rankOf(c) + 2);
export const PUNTO_BETS = ["speler", "bank", "gelijk"] as const;
export function playPunto(pick: string, rng: Rng): Outcome {
  const player = [draw(rng), draw(rng)];
  const bank = [draw(rng), draw(rng)];
  const sum = (cards: Card[]) => cards.reduce((n, c) => n + baccarat(c), 0) % 10;
  if (sum(player) < 8 && sum(bank) < 8) {
    let third: number | null = null;
    if (sum(player) <= 5) {
      const c = draw(rng);
      player.push(c);
      third = baccarat(c);
    }
    const b = sum(bank);
    const takes = third === null ? b <= 5 : b <= 2 || (b === 3 && third !== 8) || (b === 4 && third >= 2 && third <= 7) || (b === 5 && third >= 4 && third <= 7) || (b === 6 && third >= 6 && third <= 7);
    if (takes) bank.push(draw(rng));
  }
  const [p, b] = [sum(player), sum(bank)];
  const result = p > b ? "speler" : b > p ? "bank" : "gelijk";
  const pays = result === "gelijk" ? (pick === "gelijk" ? 900 : 100) : pick !== result ? 0 : result === "speler" ? 200 : 195;
  return { pays, text: `Speler ${p} (${player.map(cardText).join(" ")}), bank ${b} (${bank.map(cardText).join(" ")}).` };
}

export function playWar(rng: Rng): Outcome {
  const [mine, house] = [draw(rng), draw(rng)];
  const pays = rankOf(mine) > rankOf(house) ? 200 : rankOf(mine) === rankOf(house) ? 50 : 0;
  return { pays, cards: [mine, house], text: `Jij ${cardText(mine)}, huis ${cardText(house)}.${pays === 50 ? " Gelijk: je krijgt de helft terug." : ""}` };
}

export function playKeno(picks: number[], rng: Rng): Outcome {
  const { numbers, drawn, pays } = CASINO.keno;
  const pool = Array.from({ length: numbers }, (_, i) => i + 1);
  const out: number[] = [];
  for (let i = 0; i < drawn; i++) out.push(pool.splice(rng(pool.length), 1)[0]!);
  const hits = picks.filter((n) => out.includes(n)).length;
  return { pays: pays[hits]! * 100, numbers: out.sort((a, b) => a - b), text: `${hits} goed. Getrokken: ${out.join(", ")}.` };
}
export const validKeno = (picks: number[]) =>
  picks.length === CASINO.keno.picks && new Set(picks).size === picks.length && picks.every((n) => Number.isInteger(n) && n >= 1 && n <= CASINO.keno.numbers);

// --- Hoger lager --------------------------------------------------------------

/** Uitbetaling voor deze gok, of 0 als hij onmogelijk is. Gelijk verliest. */
export function highLowPays(card: Card, guess: "hoger" | "lager"): number {
  const good = guess === "hoger" ? 12 - rankOf(card) : rankOf(card);
  return good === 0 ? 0 : Math.floor((CASINO.highlowReturnBp * 13) / (100 * good));
}
export function playHighLow(card: Card, guess: "hoger" | "lager", rng: Rng): Outcome {
  const next = draw(rng);
  const won = guess === "hoger" ? rankOf(next) > rankOf(card) : rankOf(next) < rankOf(card);
  return { pays: won ? highLowPays(card, guess) : 0, cards: [card, next], text: `De volgende kaart is ${cardText(next)}.` };
}

// --- Blackjack ----------------------------------------------------------------

export interface Blackjack { player: Card[]; dealer: Card[]; doubled: boolean }
export function handValue(cards: Card[]): number {
  let total = cards.reduce((n, c) => n + (rankOf(c) === 12 ? 11 : Math.min(10, rankOf(c) + 2)), 0);
  for (let aces = cards.filter((c) => rankOf(c) === 12).length; total > 21 && aces > 0; aces--) total -= 10;
  return total;
}
export const dealBlackjack = (rng: Rng): Blackjack => ({ player: [draw(rng), draw(rng)], dealer: [draw(rng), draw(rng)], doubled: false });
const natural = (cards: Card[]) => cards.length === 2 && handValue(cards) === 21;

/** Geeft de uitslag, of null zolang de speler nog aan zet is. `pays` rekent over de (verdubbelde) inzet. */
export function moveBlackjack(hand: Blackjack, move: "deal" | "hit" | "stand" | "double", rng: Rng): Outcome | null {
  if (move === "hit" || move === "double") hand.player.push(draw(rng));
  if (move === "double") hand.doubled = true;
  const mine = handValue(hand.player);
  const show = (word: string, pays: number): Outcome => ({ pays, text: `${word} Jij ${mine}, huis ${handValue(hand.dealer)}.` });
  if (move === "deal") {
    if (natural(hand.player)) return natural(hand.dealer) ? show("Allebei blackjack, je krijgt je inzet terug.", 100) : show("Blackjack!", 250);
    if (natural(hand.dealer)) return show("Het huis heeft blackjack.", 0);
    return null;
  }
  if (mine > 21) return show("Kapot.", 0);
  if (move === "hit" && mine < 21) return null;
  while (handValue(hand.dealer) < 17) hand.dealer.push(draw(rng));
  const house = handValue(hand.dealer);
  if (house > 21 || mine > house) return show("Gewonnen.", 200);
  return mine === house ? show("Gelijk, je krijgt je inzet terug.", 100) : show("Verloren.", 0);
}

// --- Poker: vijf kaarten, één keer ruilen ----------------------------------------

export interface PokerHand { name: string; times: number }
export const POKER_PAYS = [
  { name: "Royal flush", times: 250 }, { name: "Straight flush", times: 50 }, { name: "Vier gelijke", times: 25 }, { name: "Full house", times: 8 },
  { name: "Flush", times: 5 }, { name: "Straat", times: 4 }, { name: "Drie gelijke", times: 3 }, { name: "Twee paar", times: 2 }, { name: "Paar boeren of hoger", times: 1 },
] as const;

/** Trekt zonder teruglegging. */
export function drawFresh(taken: Card[], count: number, rng: Rng): Card[] {
  const deck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !taken.includes(c));
  return Array.from({ length: count }, () => deck.splice(rng(deck.length), 1)[0]!);
}
export function pokerHand(cards: Card[]): PokerHand | null {
  const ranks = cards.map(rankOf).sort((a, b) => a - b);
  const groups = [...new Set(ranks)].map((r) => ({ r, n: ranks.filter((x) => x === r).length })).sort((a, b) => b.n - a.n);
  const flush = new Set(cards.map(suitOf)).size === 1;
  const low = ranks.join() === "0,1,2,3,12";
  const straight = groups.length === 5 && (ranks[4]! - ranks[0]! === 4 || low);
  const [a, b] = groups;
  const index =
    straight && flush ? (ranks[0] === 8 ? 0 : 1) : a!.n === 4 ? 2 : a!.n === 3 && b!.n === 2 ? 3 : flush ? 4 : straight ? 5 : a!.n === 3 ? 6 : a!.n === 2 && b!.n === 2 ? 7 : a!.n === 2 && a!.r >= 9 ? 8 : -1;
  return index < 0 ? null : (POKER_PAYS as readonly PokerHand[])[index]!;
}
export function finishPoker(cards: Card[], hold: number[], rng: Rng): Outcome {
  const fresh = drawFresh(cards, 5 - hold.length, rng);
  const result = cards.map((c, i) => (hold.includes(i) ? c : fresh.shift()!));
  const hand = pokerHand(result);
  return { pays: (hand?.times ?? 0) * 100, cards: result, text: `${result.map(cardText).join(" ")}. ${hand?.name ?? "Niets"}.` };
}
