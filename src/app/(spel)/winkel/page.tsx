import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { carArt, itemArt } from "@/art";
import { BuyControl } from "@/components/buy-control";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { CARS, DEFENSES, PLANES, SHOP, TOOLS, WEAPONS } from "@/config/balance";
import { weaponPower, weaponPrice } from "@/game/combat";
import { formatChance, formatMoney, formatNumber } from "@/game/format";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Winkel" };

export default async function Shop() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const card = (item: { id: string; name: string; price: bigint }, art: string, action: string, text: string, single = false, owned = false) => (
    <li key={item.id} className="grid content-between gap-3 rounded border border-lijn bg-water p-3">
      <Art svg={art} className="h-24" />
      <div>
        <p className="font-semibold">{item.name}</p>
        <p className="text-sm text-mist">{text}</p>
      </div>
      {action === "buyItem" && !single ? (
        <BuyControl id={item.id} name={item.name} price={item.price} cash={o.cash} max={SHOP.maxPerPurchase} locked={!!o.jail} />
      ) : (
        <Submit name="do" value={`${action}:${item.id}`} quiet disabled={owned || !!o.jail || o.cash < item.price} aria-label={`Kopen: ${item.name}`}>
          {owned ? "In bezit" : formatMoney(item.price)}
        </Submit>
      )}
    </li>
  );
  const grid = "grid gap-4 sm:grid-cols-2 lg:grid-cols-4";
  return (
    <>
      <PageTitle scene="aanval" title="Winkel">
        Je betaalt contant. Wapens en verdediging verhogen je power. Je hebt nu {formatNumber(o.player.power)} power.
      </PageTitle>
      <ActionForm action={playAction} className="grid gap-5">
        <input type="hidden" name="key" value={randomUUID()} />
        <Panel title="Wapens">
          <ul className={grid}>
            {WEAPONS.map((w) =>
              card({ ...w, price: weaponPrice(w.price, player.type) }, itemArt(w.id), "buyItem", `${formatNumber(weaponPower(w.power, player.type))} power. Je hebt er ${formatNumber(o.owned(w.id))}.`),
            )}
          </ul>
        </Panel>
        <Panel title="Verdediging">
          <ul className={grid}>{DEFENSES.map((d) => card(d, itemArt(d.id), "buyItem", `${formatNumber(d.power)} power. Je hebt er ${formatNumber(o.owned(d.id))}.`))}</ul>
        </Panel>
        <Panel title="Gereedschap">
          <ul className={grid}>
            {TOOLS.map((t) => card(t, itemArt(t.id), "buyItem", `${t.bonusBp ? `${formatChance(t.bonusBp)} extra kans. ` : ""}Je hebt er ${o.owned(t.id)}.`))}
          </ul>
        </Panel>
        <Panel title="Showroom">
          <ul className={grid}>{CARS.map((c) => card(c, carArt(c.id), "buyCar", "Zonder schade"))}</ul>
        </Panel>
        <Panel title="Vliegtuigen">
          <ul className={grid}>
            {PLANES.map((p) => card(p, itemArt(p.id), "buyItem", `Reizen in ${p.travelSeconds / 60} min`, true, o.owned(p.id) > 0))}
          </ul>
        </Panel>
      </ActionForm>
    </>
  );
}
