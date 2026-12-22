import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { itemArt } from "@/art";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { COUNTRIES, GOODS } from "@/config/balance";
import { formatMoney } from "@/game/format";
import { roomFor } from "@/game/trade";
import { liveCtx } from "@/server/context";
import { getOverview } from "@/server/overview";
import { currentPrices } from "@/server/trade";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Smokkelen" };

export default async function Smuggle() {
  const { player } = await requireSession();
  const [o, price] = await Promise.all([getOverview(player.id), currentPrices(liveCtx)]);
  const country = o.player.country;
  return (
    <>
      <PageTitle scene="smokkelen" title="Smokkelen">
        Koop goedkoop in {country} en verkoop duurder in een ander land. Elk heel uur zijn er nieuwe prijzen. Je eerste verkoop per
        uur telt mee voor je rang.
      </PageTitle>
      <div className="grid gap-5">
        <p className="text-mist">
          Je kunt nog <strong className="text-tekst">{roomFor("drink", o.player.rankPoints, o.owned)} drank</strong> en{" "}
          <strong className="text-tekst">{roomFor("drugs", o.player.rankPoints, o.owned)} drugs</strong> meenemen.
        </p>
        <Panel flush>
          <ul className="divide-y divide-lijn/60">
            {GOODS.map((g) => {
              const have = o.owned(g.id);
              const room = roomFor(g.kind, o.player.rankPoints, o.owned);
              const most = Math.min(room, Number(o.cash / price(country, g.id)));
              return (
                <li key={g.id} className="px-4 py-3">
                  <ActionForm action={playAction} className="flex flex-wrap items-center gap-3">
                    <input type="hidden" name="key" value={randomUUID()} />
                    <Art svg={itemArt(g.id)} className="h-14 w-24 rounded bg-water" />
                    <div className="min-w-28 flex-1">
                      <p className="font-semibold">{g.name}</p>
                      <p className="text-sm text-mist">
                        {formatMoney(price(country, g.id))} per stuk · je hebt {have}
                      </p>
                    </div>
                    <input
                      key={`${have}-${most}`}
                      name="amount"
                      aria-label={`Aantal ${g.name}`}
                      inputMode="numeric"
                      defaultValue={have || most || 1}
                      className="veld !w-20"
                    />
                    <Submit name="do" value={`buy:${g.id}`} disabled={!!o.jail || most < 1}>
                      Kopen
                    </Submit>
                    <Submit name="do" value={`sell:${g.id}`} quiet disabled={!!o.jail || have < 1}>
                      Verkopen
                    </Submit>
                  </ActionForm>
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel title="Prijzen dit uur" flush>
          <table className="tabel">
            <thead>
              <tr>
                <th>Land</th>
                {GOODS.map((g) => (
                  <th key={g.id} className="text-right">
                    {g.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COUNTRIES.map((c) => (
                <tr key={c} className={c === country ? "bg-staal font-semibold text-lamp" : ""}>
                  <td>{c}</td>
                  {GOODS.map((g) => (
                    <td key={g.id} className="text-right">
                      {formatMoney(price(c, g.id))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </>
  );
}
