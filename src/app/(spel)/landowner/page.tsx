import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { itemArt } from "@/art";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel, PlayerLink } from "@/components/ui";
import { COUNTRIES, LAND } from "@/config/balance";
import { landChanceBp, landPending } from "@/game/estate";
import { formatChance, formatMoney } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Landowner" };

export default async function Landowner() {
  const { player } = await requireSession();
  const [o, lands] = await Promise.all([getOverview(player.id), db.land.findMany({ where: { ownerId: { not: null } }, include: { owner: { select: { name: true, power: true } } } })]);
  const pending = (l: (typeof lands)[number]) => landPending(l.pending, l.settledAt.getTime(), o.now).pending;
  const mine = lands.find((l) => l.ownerId === player.id);
  const here = lands.find((l) => l.country === o.player.country);
  const jet = o.owned(LAND.jet.id) > 0;
  const wait = o.readyAt("landownerRobbery");
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  return (
    <>
      <PageTitle scene="land" title="Landowner">
        Elk land heeft één eigenaar. Die verdient {formatMoney(LAND.incomePerHour)} per uur, met maximaal {LAND.maxHours} uur in kas. Andere spelers kunnen die kas overvallen.
      </PageTitle>
      <div className="grid gap-5">
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {mine && (
            <Panel title={`Jouw land: ${mine.country}`}>
              <ActionForm action={playAction}>
                {key}
                <p>
                  In kas: <b>{formatMoney(pending(mine))}</b>
                </p>
                <Submit name="do" value="landCollect" disabled={!!o.jail || pending(mine) === 0n}>Ophalen</Submit>
                <p className="text-sm text-mist">Raak je overvallen, dan verlies je 25 tot 60% van wat er in kas zit. Haal het dus op tijd op.</p>
              </ActionForm>
            </Panel>
          )}
          {here?.ownerId !== player.id && (
            <Panel title={o.player.country}>
              <ActionForm action={playAction}>
                {key}
                {here ? (
                  <>
                    <p>
                      Van <PlayerLink name={here.owner!.name} />. In kas: <b>{formatMoney(pending(here))}</b>
                    </p>
                    <p className="text-mist">
                      Kans {formatChance(landChanceBp(o.player.power, here.owner!.power))}. Kost {LAND.robbery.bullets} kogels. Mislukt het, dan zit je vast.
                    </p>
                    {wait && (
                      <p className="text-mist">
                        Overvallen kan over <Countdown now={o.now} until={wait} />
                      </p>
                    )}
                    <Submit name="do" value="landRob" disabled={!!o.jail || !!wait || o.player.bullets < LAND.robbery.bullets || pending(here) === 0n}>Overvallen</Submit>
                  </>
                ) : (
                  <>
                    <p>{o.player.country} heeft nog geen landowner. Je betaalt van je bank.</p>
                    <Submit name="do" value="landBuy" disabled={!!o.jail || !!mine || o.bank < LAND.price}>Kopen voor {formatMoney(LAND.price)}</Submit>
                  </>
                )}
              </ActionForm>
            </Panel>
          )}
          <Panel title={LAND.jet.name}>
            <ActionForm action={playAction}>
              {key}
              <Art svg={itemArt(LAND.jet.id)} className="h-24" />
              <p>Reis elke {LAND.jet.travelSeconds / 60} minuten. Alleen een landowner kan het kopen. Je houdt het zolang je leeft.</p>
              <Submit name="do" value="landJet" disabled={jet || !mine || o.cash < LAND.jet.price}>
                {jet ? "In bezit" : formatMoney(LAND.jet.price)}
              </Submit>
            </ActionForm>
          </Panel>
        </div>
        <Panel title="Alle landen" flush>
          <table className="tabel">
            <thead>
              <tr>
                <th>Land</th>
                <th>Landowner</th>
                <th className="text-right">In kas</th>
              </tr>
            </thead>
            <tbody>
              {COUNTRIES.map((c) => {
                const l = lands.find((x) => x.country === c);
                return (
                  <tr key={c}>
                    <td>{c}</td>
                    <td>{l ? <PlayerLink name={l.owner!.name} /> : <span className="text-mist">Te koop</span>}</td>
                    <td className="text-right">{l ? formatMoney(pending(l)) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      </div>
    </>
  );
}
