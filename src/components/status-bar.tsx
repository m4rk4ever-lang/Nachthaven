import Link from "next/link";
import { formatMoney, formatNumber } from "@/game/format";
import type { getOverview } from "@/server/overview";
import { Countdown } from "./countdown";

function Item({ label, children, wide, href }: { label: string; children: React.ReactNode; wide?: boolean; href?: string }) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2 sm:col-span-1" : ""}`}>
      <dt className="text-xs text-mist">{label}</dt>
      <dd className="truncate font-semibold">{href ? <Link href={href} className="hover:text-lamp">{children}</Link> : children}</dd>
    </div>
  );
}

export function StatusBar({ overview: o }: { overview: Awaited<ReturnType<typeof getOverview>> }) {
  const crime = o.readyAt("crime");
  return (
    <dl
      aria-label="Status"
      className="grid grid-cols-4 gap-x-4 gap-y-2 px-4 py-2.5 text-sm sm:grid-cols-5 lg:flex lg:flex-wrap lg:gap-x-8"
    >
      <Item label="Contant" wide href="/bank">{formatMoney(o.cash)}</Item>
      <Item label="Bank" wide href="/bank">{formatMoney(o.bank)}</Item>
      <Item label="Rang" wide href="/rangen">
        {o.rank.name} <span className="font-normal text-mist">{o.rank.percent}%</span>
      </Item>
      <Item label="Gezondheid" href="/veiligheid">{o.player.health}%</Item>
      <Item label="Power" href="/powerlijst">{formatNumber(o.player.power)}</Item>
      <Item label="Kogels" href="/kogels">{formatNumber(o.player.bullets)}</Item>
      <Item label="Land" href="/reizen">{o.player.country}</Item>
      <Item label="Misdaad" wide>
        {crime ? (
          <Countdown key={crime} until={crime} now={o.now} />
        ) : (
          <Link href="/misdaad" className="text-goed">
            Klaar
          </Link>
        )}
      </Item>
      {o.jail && (
        <Item label="Gevangenis" wide>
          <span className="text-slecht">
            <Countdown key={o.jail.until} until={o.jail.until} now={o.now} done="Vrij" />
          </span>
        </Item>
      )}
    </dl>
  );
}
