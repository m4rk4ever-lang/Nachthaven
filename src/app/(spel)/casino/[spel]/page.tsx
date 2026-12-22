import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Field, Submit } from "@/components/forms";
import { LogPanel } from "@/components/log-panel";
import { PageTitle, Panel, PlayerLink } from "@/components/ui";
import { CASINO, type CasinoGame } from "@/config/balance";
import { cardText, handValue, highLowPays, isRed, POKER_PAYS, PUNTO_BETS, ROULETTE_BETS, type Card } from "@/game/casino";
import { formatMoney } from "@/game/format";
import { isGame, visibleHand } from "@/server/casino";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Casino" };

const RULES: Record<CasinoGame, string> = {
  blackjack: "Kom dichter bij 21 dan het huis. Het huis past op 17. Blackjack betaalt 2,5x je inzet.",
  fruit: "Drie gelijke winnen: kers 5x, citroen 7x, druif 12x, bel 25x, zeven 50x. Twee kersen betalen 2x.",
  punto: "Wie zit het dichtst bij 9? Speler betaalt 2x, bank 1,95x en gelijk 9x.",
  poker: "Je krijgt vijf kaarten en mag één keer ruilen.",
  highlow: "Is de volgende kaart hoger of lager? Gelijk verliest. Hoe kleiner je kans, hoe hoger de uitbetaling.",
  keno: `Kies ${CASINO.keno.picks} nummers van 1 tot en met ${CASINO.keno.numbers}. Drie goed betaalt 3x, vier 12x, vijf 800x.`,
  war: "Hoogste kaart wint en betaalt 2x. Bij gelijk krijg je de helft terug.",
  number: "Kies een nummer van 1 tot en met 10. Goed betaalt 9x je inzet.",
  roulette: "Een nummer betaalt 36x, een vak 2x. Bij 0 verliezen alle vakken.",
};

function Cards({ cards, hidden = 0 }: { cards: Card[]; hidden?: number }) {
  const card = "grid h-20 w-14 place-items-center rounded border text-xl font-bold";
  return (
    <div className="flex flex-wrap gap-2">
      {cards.map((c, i) => (
        <span key={i} className={`${card} border-white bg-[#f3efe2] ${isRed(c) ? "text-[#b3301f]" : "text-water"}`}>
          {cardText(c)}
        </span>
      ))}
      {Array.from({ length: hidden }, (_, i) => (
        <span key={`h${i}`} aria-label="Dichte kaart" className={`${card} border-lijn bg-[#5a1f33]`} />
      ))}
    </div>
  );
}

export default async function Game({ params }: { params: Promise<{ spel: string }> }) {
  const { player } = await requireSession();
  const { spel } = await params;
  if (!isGame(spel)) notFound();
  const o = await getOverview(player.id);
  const [object, hand] = await Promise.all([
    db.casinoObject.findUnique({ where: { game_country: { game: spel, country: o.player.country } }, include: { owner: { select: { name: true } } } }),
    visibleHand(player.id),
  ]);
  const own = object?.ownerId === player.id;
  const max = object?.ownerId ? object.maxBet : CASINO.houseMaxBet;
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  const pick =
    spel === "roulette" ? (
      <Field label="Nummer of vak" name="pick" required autoComplete="off" list="vakken" hint={`0 tot en met 36, of: ${ROULETTE_BETS.join(", ")}.`} />
    ) : spel === "number" ? (
      <Field label="Nummer" name="pick" required inputMode="numeric" autoComplete="off" hint="1 tot en met 10" />
    ) : spel === "keno" ? (
      <Field label="Nummers" name="pick" required autoComplete="off" placeholder="4 17 23 48 71" hint="Vijf nummers met een spatie ertussen" />
    ) : spel === "punto" ? (
      <label className="grid gap-1.5 font-medium">
        Waar zet je op?
        <select name="pick" className="veld">
          {PUNTO_BETS.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
      </label>
    ) : null;

  return (
    <>
      <PageTitle title={CASINO.games[spel].name}>{RULES[spel]}</PageTitle>
      <div className="grid gap-5">
        {hand && hand.game !== spel && (
          <p>
            Je hebt nog een hand openstaan bij{" "}
            <Link href={`/casino/${hand.game}`} className="link">
              {CASINO.games[hand.game].name}
            </Link>
            . Maak die eerst af.
          </p>
        )}
        {hand?.game === spel ? (
          <Panel title={`Inzet ${formatMoney(hand.bet)}`}>
            <ActionForm action={playAction}>
              {key}
              {spel === "blackjack" && (
                <>
                  <p className="text-mist">Huis</p>
                  <Cards cards={hand.dealer} hidden={1} />
                  <p className="text-mist">Jij, {handValue(hand.cards)}</p>
                  <Cards cards={hand.cards} />
                  <div className="flex flex-wrap gap-3">
                    <Submit name="do" value="casinoMove:hit">Kaart</Submit>
                    <Submit name="do" value="casinoMove:stand" quiet>Passen</Submit>
                    <Submit name="do" value="casinoMove:double" quiet disabled={hand.cards.length !== 2 || o.cash < hand.bet}>Verdubbelen</Submit>
                  </div>
                </>
              )}
              {spel === "poker" && (
                <>
                  <p>Vink aan wat je wilt houden.</p>
                  <div className="flex flex-wrap gap-3">
                    {hand.cards.map((c, i) => (
                      <label key={c} className="grid cursor-pointer justify-items-center gap-2 rounded p-1 has-checked:bg-staal">
                        <Cards cards={[c]} />
                        <input type="checkbox" name="hold" value={i} aria-label={`${cardText(c)} houden`} className="size-5 accent-lamp" />
                      </label>
                    ))}
                  </div>
                  <div>
                    <Submit name="do" value="casinoMove:draw">Ruilen en tonen</Submit>
                  </div>
                </>
              )}
              {spel === "highlow" && (
                <>
                  <Cards cards={hand.cards} hidden={1} />
                  <div className="flex flex-wrap gap-3">
                    {(["hoger", "lager"] as const).map((g) => {
                      const pays = highLowPays(hand.cards[0]!, g);
                      return (
                        <Submit key={g} name="do" value={`casinoMove:${g}`} disabled={pays === 0}>
                          {g === "hoger" ? "Hoger" : "Lager"} {pays > 0 && `(${(pays / 100).toLocaleString("nl-NL")}x)`}
                        </Submit>
                      );
                    })}
                  </div>
                </>
              )}
            </ActionForm>
          </Panel>
        ) : (
          !own && (
            <Panel>
              <ActionForm action={playAction}>
                {key}
                {pick}
                <Field label="Inzet" name="bet" inputMode="numeric" required autoComplete="off" defaultValue="100" hint={`${formatMoney(CASINO.minBet)} tot ${formatMoney(max)}. Je hebt ${formatMoney(o.cash)} contant.`} />
                <div>
                  <Submit name="do" value={`casinoPlay:${spel}`} disabled={hand !== null}>
                    Spelen
                  </Submit>
                </div>
              </ActionForm>
              <datalist id="vakken">
                {ROULETTE_BETS.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </Panel>
          )
        )}
        {spel === "poker" && (
          <Panel title="Uitbetaling" flush>
            <table className="tabel">
              <tbody>
                {POKER_PAYS.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td className="text-right">{p.times}x</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
        <Panel title={`Eigenaar in ${o.player.country}`}>
          <ActionForm action={playAction}>
            {key}
            {own ? (
              <>
                <p>
                  Dit object is van jou. Resultaat tot nu toe: <strong className={object.profit < 0n ? "text-slecht" : "text-goed"}>{formatMoney(object.profit)}</strong>. Verlies en winst lopen via je bank.
                </p>
                <Field label="Maximale inzet" name="amount" inputMode="numeric" defaultValue={String(object.maxBet)} required />
                <div>
                  <Submit name="do" value={`casinoMax:${spel}`}>Opslaan</Submit>
                </div>
              </>
            ) : object?.owner ? (
              <p>
                Dit object is van <PlayerLink name={object.owner.name} />.
              </p>
            ) : (
              <>
                <p>
                  Dit object is te koop voor {formatMoney(CASINO.objectPrice)} van je bank. Je ontvangt elk verlies van spelers en betaalt hun winst. Ga je dood, dan raak je het kwijt.
                </p>
                <div>
                  <Submit name="do" value={`casinoBuy:${spel}`} quiet disabled={o.bank < CASINO.objectPrice}>Kopen</Submit>
                </div>
              </>
            )}
          </ActionForm>
        </Panel>
        <LogPanel kinds={spel === "poker" ? ["POKER"] : ["CASINO"]} />
      </div>
    </>
  );
}
