import { CASINO, LOTTERY, type CasinoGame } from "@/config/balance";
import { Prisma, type CasinoHand } from "@/generated/prisma/client";
import {
  dealBlackjack, drawFresh, finishPoker, highLowPays, moveBlackjack, payout, playFruit, playHighLow, playKeno, playNumber, playPunto, playRoulette, playWar,
  PUNTO_BETS, ROULETTE_BETS, validKeno, type Blackjack, type Card, type Outcome,
} from "@/game/casino";
import { formatMoney, formatNumber } from "@/game/format";
import { parseAmount } from "@/game/money";
import type { Rng } from "@/game/random";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { logGame } from "./game-log";
import { post, type Posting } from "./ledger";

type Input = { playerId: string; key: string };
export const isGame = (id: string): id is CasinoGame => Object.hasOwn(CASINO.games, id);
const STATEFUL = ["blackjack", "poker", "highlow"] as const;
type Stateful = (typeof STATEFUL)[number];
const isStateful = (g: CasinoGame): g is Stateful => (STATEFUL as readonly string[]).includes(g);

function stakeOrThrow(raw: string): bigint {
  const bet = parseAmount(raw);
  if (!bet || bet < CASINO.minBet) throw new GameError(`De inzet is minimaal ${formatMoney(CASINO.minBet)}.`);
  return bet;
}
const objectId = (game: string, country: string) => ({ game_country: { game, country } });
const bankOf = async (tx: Tx, playerId: string) => (await tx.account.findUniqueOrThrow({ where: { playerId_kind: { playerId, kind: "BANK" } } })).balance;

/** Zoekt de eigenaar vooraf, zodat die op de goede volgorde gelockt wordt. */
async function table(playerId: string, game: CasinoGame) {
  const { country } = await db.player.findUniqueOrThrow({ where: { id: playerId } });
  const object = await db.casinoObject.findUnique({ where: objectId(game, country) });
  return { country, ownerId: object?.ownerId ?? null };
}
/** Controleert na de lock land, eigenaar en maximale inzet. */
async function openTable(tx: Tx, game: CasinoGame, expected: { country: string; ownerId: string | null }, country: string, playerId: string, bet: bigint) {
  const object = await tx.casinoObject.findUnique({ where: objectId(game, expected.country) });
  const ownerId = object?.ownerId ?? null;
  if (country !== expected.country || ownerId !== expected.ownerId) throw new GameError("Er veranderde net iets. Probeer het opnieuw.");
  if (ownerId === playerId) throw new GameError("Je kunt niet in je eigen casino spelen.");
  const maxBet = ownerId ? object!.maxBet : CASINO.houseMaxBet;
  if (bet > maxBet) throw new GameError(`De maximale inzet is ${formatMoney(maxBet)}.`);
  // De eigenaar moet de hoogste winst kunnen betalen. Zo ontstaat er nooit geld uit het niets.
  if (ownerId && (await bankOf(tx, ownerId)) < bet * BigInt(CASINO.games[game].top - 1)) throw new GameError("De eigenaar heeft te weinig geld voor deze inzet. Zet minder in.");
  return ownerId;
}
const trackProfit = (tx: Tx, game: string, country: string, ownerId: string | null, amount: bigint) =>
  ownerId && amount !== 0n ? tx.casinoObject.updateMany({ where: { game, country, ownerId }, data: { profit: { increment: amount } } }) : null;

function describe(outcome: Outcome, bet: bigint, won: bigint): ActionResult {
  const net = won - bet;
  const tail = net > 0n ? `Je wint ${formatMoney(net)}.` : net === 0n ? "Je krijgt je inzet terug." : `Je verliest ${formatMoney(-net)}.`;
  return { tone: net > 0n ? "goed" : net === 0n ? "neutraal" : "slecht", message: `${outcome.text} ${tail}` };
}

function playOnce(game: CasinoGame, pick: string, rng: Rng): Outcome {
  switch (game) {
    case "number": {
      const n = Number(pick);
      if (!Number.isInteger(n) || n < 1 || n > 10) throw new GameError("Kies een nummer van 1 tot en met 10.");
      return playNumber(n, rng);
    }
    case "roulette":
      if (!(ROULETTE_BETS as readonly string[]).includes(pick) && !/^([0-9]|[12][0-9]|3[0-6])$/.test(pick)) throw new GameError("Kies een nummer van 0 tot en met 36, of een vak.");
      return playRoulette(pick, rng);
    case "punto":
      if (!(PUNTO_BETS as readonly string[]).includes(pick)) throw new GameError("Kies speler, bank of gelijk.");
      return playPunto(pick, rng);
    case "keno": {
      const picks = pick.split(/[\s,]+/).filter(Boolean).map(Number);
      if (!validKeno(picks)) throw new GameError(`Kies ${CASINO.keno.picks} verschillende nummers van 1 tot en met ${CASINO.keno.numbers}.`);
      return playKeno(picks, rng);
    }
    case "fruit":
      return playFruit(rng);
    case "war":
      return playWar(rng);
    default:
      throw new GameError("Dit spel start je anders.");
  }
}

/** Speelt een spel dat in één keer klaar is, of deelt een nieuwe hand. */
export async function play(ctx: Ctx, { playerId, key, game, bet: raw, pick }: Input & { game: string; bet: string; pick: string }): Promise<ActionResult> {
  if (!isGame(game)) throw new GameError("Dit spel bestaat niet.");
  const bet = stakeOrThrow(raw);
  const expected = await table(playerId, game);
  const others = expected.ownerId && expected.ownerId !== playerId ? [expected.ownerId] : [];
  return runPlayerAction(ctx, { playerId, others, key, action: `casino:${game}` }, async (tx, player, now) => {
    const ownerId = await openTable(tx, game, expected, player.country, playerId, bet);
    if (isStateful(game)) return deal(tx, ctx, now, { playerId, game, country: player.country, ownerId, bet });

    const outcome = playOnce(game, pick, ctx.rng);
    const won = payout(bet, outcome.pays);
    const net = won - bet;
    // De inzet moet er echt zijn, ook als je wint of gelijkspeelt.
    if ((await tx.account.findUniqueOrThrow({ where: { playerId_kind: { playerId, kind: "CASH" } } })).balance < bet) throw new GameError("Je hebt niet genoeg contant geld.");
    if (net !== 0n) {
      const house: Posting["account"] = ownerId ? { playerId: ownerId, kind: "BANK" } : { system: net > 0n ? "BRON_CASINO" : "PUT_CASINO" };
      await post(tx, now, "CASINO", [{ account: { playerId, kind: "CASH" }, amount: net }, { account: house, amount: -net }], CASINO.games[game].name);
      await trackProfit(tx, game, player.country, ownerId, -net);
    }
    if (net >= 100_000n) await logGame(tx, "CASINO", `${player.name} wint ${formatMoney(net)} met ${CASINO.games[game].name}`, now);
    return describe(outcome, bet, won);
  });
}

type State = { hand: Blackjack } | { cards: Card[] };
/** Zet inzet en hoogste winst apart, zodat de uitbetaling altijd gedekt is. */
async function deal(tx: Tx, ctx: Ctx, now: Date, t: { playerId: string; game: Stateful; country: string; ownerId: string | null; bet: bigint }): Promise<ActionResult> {
  if (await tx.casinoHand.findUnique({ where: { playerId: t.playerId } })) throw new GameError("Maak eerst je lopende hand af.");
  const reserve = t.ownerId ? t.bet * BigInt(CASINO.games[t.game].top - 1) : 0n;
  const postings: Posting[] = [
    { account: { playerId: t.playerId, kind: "CASH" }, amount: -t.bet },
    { account: { system: "KLUIS_CASINO" }, amount: t.bet + reserve },
  ];
  if (t.ownerId && reserve > 0n) postings.push({ account: { playerId: t.ownerId, kind: "BANK" }, amount: -reserve });
  await post(tx, now, "CASINO_INZET", postings, CASINO.games[t.game].name);
  const state: State = t.game === "blackjack" ? { hand: dealBlackjack(ctx.rng) } : { cards: drawFresh([], t.game === "poker" ? 5 : 1, ctx.rng) };
  const hand = await tx.casinoHand.create({ data: { ...t, reserve, state: state as unknown as Prisma.InputJsonObject, createdAt: now } });
  if ("hand" in state) {
    const outcome = moveBlackjack(state.hand, "deal", ctx.rng);
    if (outcome) return finish(tx, now, hand, outcome);
  }
  return { tone: "neutraal", message: "De kaarten liggen op tafel. Jij bent aan zet." };
}

async function finish(tx: Tx, now: Date, hand: CasinoHand, outcome: Outcome): Promise<ActionResult> {
  const won = payout(hand.bet, outcome.pays);
  const pot = hand.bet + hand.reserve;
  const postings: Posting[] = [{ account: { system: "KLUIS_CASINO" }, amount: -pot }];
  if (won > 0n) postings.push({ account: { playerId: hand.playerId, kind: "CASH" }, amount: won });
  const rest = pot - won;
  if (hand.ownerId) {
    if (rest > 0n) postings.push({ account: { playerId: hand.ownerId, kind: "BANK" }, amount: rest });
  } else if (rest !== 0n) {
    // Zonder eigenaar vult het huis aan, of verdwijnt de rest.
    postings.push({ account: { system: rest > 0n ? "PUT_CASINO" : "BRON_CASINO" }, amount: rest });
  }
  await post(tx, now, "CASINO_UITSLAG", postings, CASINO.games[hand.game as CasinoGame].name);
  await tx.casinoHand.delete({ where: { playerId: hand.playerId } });
  await trackProfit(tx, hand.game, hand.country, hand.ownerId, hand.bet - won);
  if (hand.game === "poker" || won - hand.bet >= 100_000n) {
    const { name } = await tx.player.findUniqueOrThrow({ where: { id: hand.playerId } });
    const net = won - hand.bet;
    await logGame(tx, hand.game === "poker" ? "POKER" : "CASINO", `${name}, ${CASINO.games[hand.game as CasinoGame].name}: ${net >= 0n ? "+" : ""}${formatMoney(net)}`, now);
  }
  return describe(outcome, hand.bet, won);
}

/** Speelt een lopende hand verder. */
export async function playHand(ctx: Ctx, { playerId, key, move, hold }: Input & { move: string; hold: string[] }): Promise<ActionResult> {
  const before = await db.casinoHand.findUnique({ where: { playerId } });
  if (!before) throw new GameError("Je hebt geen lopende hand.");
  return runPlayerAction(ctx, { playerId, others: before.ownerId ? [before.ownerId] : [], key, action: "casino:move" }, async (tx, _player, now) => {
    const hand = await tx.casinoHand.findUnique({ where: { playerId } });
    if (!hand || hand.ownerId !== before.ownerId) throw new GameError("Deze hand is al klaar.");
    const state = hand.state as unknown as State;
    if ("hand" in state) {
      if (move !== "hit" && move !== "stand" && move !== "double") throw new GameError("Kies kaart, passen of verdubbelen.");
      if (move === "double") {
        if (state.hand.player.length !== 2) throw new GameError("Verdubbelen kan alleen met twee kaarten.");
        await post(tx, now, "CASINO_INZET", [
          { account: { playerId, kind: "CASH" }, amount: -hand.bet },
          { account: { system: "KLUIS_CASINO" }, amount: hand.bet },
        ], "Blackjack, verdubbeld");
        hand.bet *= 2n;
        // De reserve is ruim genoeg: 4x de eerste inzet, en verdubbeld win je er hooguit 2x bij.
      }
      const outcome = moveBlackjack(state.hand, move, ctx.rng);
      if (outcome) return finish(tx, now, hand, outcome);
      await tx.casinoHand.update({ where: { playerId }, data: { bet: hand.bet, state: state as unknown as Prisma.InputJsonObject } });
      return { tone: "neutraal", message: "Je krijgt een kaart." };
    }
    if (hand.game === "poker") {
      const keep = [...new Set(hold.map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < 5);
      return finish(tx, now, hand, finishPoker(state.cards, keep, ctx.rng));
    }
    if (move !== "hoger" && move !== "lager") throw new GameError("Kies hoger of lager.");
    if (highLowPays(state.cards[0]!, move) === 0) throw new GameError("Dat kan niet met deze kaart.");
    return finish(tx, now, hand, playHighLow(state.cards[0]!, move, ctx.rng));
  });
}

/** Wat de speler van zijn hand mag zien. De dichte kaart van het huis blijft geheim. */
export async function visibleHand(playerId: string) {
  const hand = await db.casinoHand.findUnique({ where: { playerId } });
  if (!hand) return null;
  const state = hand.state as unknown as State;
  const cards = "hand" in state ? state.hand.player : state.cards;
  return { game: hand.game as CasinoGame, bet: hand.bet, cards, dealer: "hand" in state ? state.hand.dealer.slice(0, 1) : [] };
}

export async function buyObject(ctx: Ctx, { playerId, key, game }: Input & { game: string }): Promise<ActionResult> {
  if (!isGame(game)) throw new GameError("Dit spel bestaat niet.");
  try {
    return await runPlayerAction(ctx, { playerId, key, action: "casino:buy" }, async (tx, player, now) => {
      const object = await tx.casinoObject.findUnique({ where: objectId(game, player.country) });
      if (object?.ownerId) throw new GameError("Dit object heeft al een eigenaar.");
      await post(tx, now, "CASINO_OBJECT", [
        { account: { playerId, kind: "BANK" }, amount: -CASINO.objectPrice },
        { account: { system: "PUT_CASINO" }, amount: CASINO.objectPrice },
      ], CASINO.games[game].name);
      const data = { ownerId: playerId, maxBet: CASINO.houseMaxBet, profit: 0n };
      if (object) {
        // Alleen als er nog steeds geen eigenaar is: twee kopers tegelijk kan niet.
        const { count } = await tx.casinoObject.updateMany({ where: { game, country: player.country, ownerId: null }, data });
        if (count === 0) throw new GameError("Dit object heeft al een eigenaar.");
      } else await tx.casinoObject.create({ data: { game, country: player.country, ...data } });
      return { tone: "goed", message: `${CASINO.games[game].name} in ${player.country} is van jou.` };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new GameError("Dit object heeft al een eigenaar.");
    throw error;
  }
}

export async function setMaxBet(ctx: Ctx, { playerId, key, game, amount: raw }: Input & { game: string; amount: string }): Promise<ActionResult> {
  const maxBet = parseAmount(raw);
  if (!maxBet || maxBet < CASINO.minBet || maxBet > CASINO.ownerMaxBet) throw new GameError(`Kies een inzet van ${formatMoney(CASINO.minBet)} tot en met ${formatMoney(CASINO.ownerMaxBet)}.`);
  return runPlayerAction(ctx, { playerId, key, action: "casino:max" }, async (tx, player) => {
    const { count } = await tx.casinoObject.updateMany({ where: { game, country: player.country, ownerId: playerId }, data: { maxBet } });
    if (count === 0) throw new GameError("Dit object is niet van jou, of je bent in een ander land.");
    return { tone: "goed", message: `De maximale inzet is nu ${formatMoney(maxBet)}.` };
  });
}

// --- Loterij -----------------------------------------------------------------

const DAY = 86_400_000;
export const nextDraw = (now: Date) => new Date((Math.floor(now.getTime() / DAY) + 1) * DAY);

export async function buyTickets(ctx: Ctx, { playerId, key, amount: raw }: Input & { amount: string }): Promise<ActionResult> {
  const count = /^[1-9]\d{0,3}$/.test(raw.trim()) ? Number(raw) : 0;
  if (count < 1 || count > LOTTERY.maxTickets) throw new GameError(`Koop 1 tot ${formatNumber(LOTTERY.maxTickets)} loten.`);
  return runPlayerAction(ctx, { playerId, key, action: "lottery" }, async (tx, _player, now) => {
    const id = { roundAt: nextDraw(now), playerId };
    const have = (await tx.lotteryTicket.findUnique({ where: { roundAt_playerId: id } }))?.count ?? 0;
    if (have + count > LOTTERY.maxTickets) throw new GameError(`Je mag ${formatNumber(LOTTERY.maxTickets)} loten per trekking. Je hebt er ${formatNumber(have)}.`);
    const cost = LOTTERY.ticketPrice * BigInt(count);
    await post(tx, now, "LOTEN", [
      { account: { playerId, kind: "CASH" }, amount: -cost },
      { account: { system: "KLUIS_LOTERIJ" }, amount: cost },
    ], `${count} loten`);
    await tx.lotteryTicket.upsert({ where: { roundAt_playerId: id }, create: { ...id, count }, update: { count: { increment: count } } });
    return { tone: "goed", message: `${formatNumber(count)} ${count === 1 ? "lot" : "loten"} gekocht. Succes.` };
  });
}

/** Periodieke taak: trekt een winnaar, met kans naar aantal loten. */
export const lotteryDraw = (rng: Rng) => async (tx: Tx, roundAt: Date, now: Date) => {
  const tickets = await tx.lotteryTicket.findMany({ where: { roundAt }, include: { player: { select: { name: true } } }, orderBy: { playerId: "asc" } });
  const total = tickets.reduce((n, t) => n + t.count, 0);
  if (total === 0) return;
  let roll = rng(total);
  const winner = tickets.find((t) => (roll -= t.count) < 0)!;
  const pot = LOTTERY.ticketPrice * BigInt(total);
  const prize = (pot * BigInt(LOTTERY.prizeBp)) / 10_000n;
  await post(tx, now, "LOTERIJ", [
    { account: { system: "KLUIS_LOTERIJ" }, amount: -pot },
    { account: { playerId: winner.playerId, kind: "BANK" }, amount: prize },
    { account: { system: "PUT_LOTERIJ" }, amount: pot - prize },
  ]);
  await tx.lotteryDraw.create({ data: { roundAt, winner: winner.player.name, prize } });
  await logGame(tx, "LOTERIJ", `${winner.player.name} wint de loterij: ${formatMoney(prize)}`, now);
  await tx.lotteryTicket.deleteMany({ where: { roundAt } });
};
