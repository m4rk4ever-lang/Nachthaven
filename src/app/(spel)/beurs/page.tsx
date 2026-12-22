import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { chartArt } from "@/art";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { LogPanel } from "@/components/log-panel";
import { Art, PageTitle, Panel } from "@/components/ui";
import { EXCHANGE, STOCKS } from "@/config/balance";
import { sellValue } from "@/game/estate";
import { formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Beurs" };

export default async function Exchange() {
  const { player } = await requireSession();
  const [o, rows, holdings] = await Promise.all([
    getOverview(player.id),
    db.stockPrice.findMany({ orderBy: { roundAt: "asc" } }),
    db.stockHolding.findMany({ where: { playerId: player.id } }),
  ]);
  const list = STOCKS.map((s) => ({ ...s, prices: rows.filter((r) => r.stockId === s.id).map((r) => r.price), mine: holdings.find((h) => h.stockId === s.id) }));
  const value = list.reduce((n, s) => n + (s.mine && s.prices.length ? sellValue(s.prices.at(-1)!, s.mine.quantity) : 0n), 0n);
  const cost = holdings.reduce((n, h) => n + h.cost, 0n);
  return (
    <>
      <PageTitle scene="beurs" title="Beurs">
        Elk uur een nieuwe koers. Je betaalt van je bank, met {EXCHANGE.feeBp / 100}% kosten bij kopen en verkopen. Zakt een koers onder {formatMoney(BigInt(EXCHANGE.bankruptBelow))}, dan is het bedrijf failliet en zijn je aandelen niets meer waard.
      </PageTitle>
      <div className="grid gap-5">
        <Panel>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ["Op je bank", formatMoney(o.bank)],
              ["Waarde aandelen", formatMoney(value)],
              ["Resultaat", <span key="r" className={value < cost ? "text-slecht" : "text-goed"}>{formatMoney(value - cost)}</span>],
              ["Nieuwe koers over", <Countdown key="c" now={o.now} until={(Math.floor(o.now / 3_600_000) + 1) * 3_600_000 + 60_000} />],
            ].map(([k, v]) => (
              <div key={String(k)}>
                <dt className="text-sm text-mist">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((s) => {
            const price = s.prices.at(-1);
            const day = s.prices.at(-25) ?? s.prices[0];
            const change = price && day ? ((price - day) / day) * 100 : 0;
            return (
              <li key={s.id} className="paneel p-4">
                <ActionForm action={playAction}>
                  <input type="hidden" name="key" value={randomUUID()} />
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="font-semibold">{s.name}</h2>
                    <p className="font-semibold">{price ? formatMoney(BigInt(price)) : "Nog dicht"}</p>
                  </div>
                  <Art svg={chartArt(s.prices)} className="h-20" />
                  <p className="text-sm text-mist">
                    <span className={change < 0 ? "text-slecht" : "text-goed"}>{change.toLocaleString("nl-NL", { maximumFractionDigits: 1, signDisplay: "exceptZero" })}%</span> in 24 uur. Je hebt er {formatNumber(s.mine?.quantity ?? 0)}.
                  </p>
                  <input name={`amount-${s.id}`} className="veld" inputMode="numeric" aria-label={`Aantal ${s.name}`} defaultValue={s.mine?.quantity ?? 10} />
                  <div className="grid grid-cols-2 gap-2">
                    <Submit name="do" value={`stockBuy:${s.id}`} disabled={!price || !!o.jail} aria-label={`Kopen: ${s.name}`}>Kopen</Submit>
                    <Submit name="do" value={`stockSell:${s.id}`} quiet disabled={!s.mine || !!o.jail} aria-label={`Verkopen: ${s.name}`}>Verkopen</Submit>
                  </div>
                </ActionForm>
              </li>
            );
          })}
        </ul>
        <LogPanel kinds={["BEURS"]} title="Beursnieuws" />
      </div>
    </>
  );
}
