import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { carArt, itemArt } from "@/art";
import { ActionForm, Field, Submit } from "@/components/forms";
import { Art, PageTitle, Panel, PlayerLink } from "@/components/ui";
import { MARKET } from "@/config/balance";
import { carModel } from "@/game/cars";
import { formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { TRADABLE } from "@/server/market";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Marktplaats" };

export default async function Market() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const include = { seller: { select: { name: true } } } as const;
  const [open, mine, cars] = await Promise.all([
    db.listing.findMany({ where: { sellerId: { not: player.id } }, include, orderBy: { createdAt: "desc" }, take: 60 }),
    db.listing.findMany({ where: { sellerId: player.id }, include, orderBy: { createdAt: "desc" } }),
    db.car.findMany({ where: { playerId: player.id, country: o.player.country } }),
  ]);
  const listed = await db.car.findMany({ where: { id: { in: [...open, ...mine].flatMap((l) => (l.carId ? [l.carId] : [])) } } });
  const free = cars.filter((c) => !mine.some((l) => l.carId === c.id));
  const items = TRADABLE.filter((t) => o.owned(t.id) > 0);
  const card = (l: (typeof open)[number]) => {
    const car = listed.find((c) => c.id === l.carId);
    const own = l.sellerId === player.id;
    const name = car ? carModel(car.modelId)!.name : l.kind === "CREDITS" ? `${formatNumber(l.quantity)} credits` : `${formatNumber(l.quantity)}x ${TRADABLE.find((t) => t.id === l.itemId)?.name ?? ""}`;
    return (
      <li key={l.id} className="grid content-between gap-3 rounded border border-lijn bg-water p-3">
        {l.kind !== "CREDITS" && <Art svg={car ? carArt(car.modelId) : itemArt(l.itemId!)} className="h-24" />}
        <div className="text-sm text-mist">
          <p className="text-base font-semibold text-tekst">{name}</p>
          {car && (
            <p>
              {car.damage}% schade, staat in {car.country}
            </p>
          )}
          {own ? <p>Van jou</p> : <p>Van <PlayerLink name={l.seller.name} /></p>}
        </div>
        {own ? (
          <Submit name="do" value={`marketCancel:${l.id}`} quiet>Intrekken, {formatMoney(l.price)}</Submit>
        ) : (
          <Submit name="do" value={`marketBuy:${l.id}`} disabled={!!o.jail || o.cash < l.price} aria-label={`Kopen: ${name}`}>
            {formatMoney(l.price)}
          </Submit>
        )}
      </li>
    );
  };
  const grid = "grid gap-4 sm:grid-cols-2 lg:grid-cols-4";
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  const nothing = free.length + items.length === 0 && o.player.credits === 0;
  return (
    <>
      <PageTitle scene="markt" title="Marktplaats">
        Handel met andere spelers. Wat je aanbiedt, wordt vastgehouden tot het verkocht is of je het intrekt. Je krijgt het geld op je bank, min {MARKET.feeBp / 100}% kosten.
      </PageTitle>
      <div className="grid gap-5">
        <Panel title="Te koop">
          {open.length === 0 ? (
            <p className="text-mist">Er staat nu niets te koop.</p>
          ) : (
            <ActionForm action={playAction}>
              {key}
              <ul className={grid}>{open.map(card)}</ul>
            </ActionForm>
          )}
        </Panel>
        <Panel title="Zelf verkopen">
          {nothing ? (
            <p className="text-mist">Je hebt hier nu niets om te verkopen. Auto&apos;s, bouwmaterialen en gereedschap kunnen op de marktplaats.</p>
          ) : (
            <ActionForm action={playAction} className="grid items-end gap-4 sm:grid-cols-4">
              {key}
              <label className="grid gap-1.5 font-medium">
                Wat
                <select name="what" className="veld">
                  {items.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}, je hebt er {formatNumber(o.owned(t.id))}
                    </option>
                  ))}
                  {free.map((c) => (
                    <option key={c.id} value={c.id}>
                      {carModel(c.modelId)!.name}, {c.damage}% schade
                    </option>
                  ))}
                  {o.player.credits > 0 && <option value="credits">Credits, je hebt er {formatNumber(o.player.credits)}</option>}
                </select>
              </label>
              <Field label="Aantal" name="amount" inputMode="numeric" defaultValue="1" required />
              <Field label="Prijs voor alles samen" name="price" inputMode="numeric" required />
              <Submit name="do" value="offer" disabled={!!o.jail || mine.length >= MARKET.maxListings}>Aanbieden</Submit>
            </ActionForm>
          )}
        </Panel>
        {mine.length > 0 && (
          <Panel title={`Jouw aanbod, ${mine.length} van ${MARKET.maxListings}`}>
            <ActionForm action={playAction}>
              {key}
              <ul className={grid}>{mine.map(card)}</ul>
            </ActionForm>
          </Panel>
        )}
      </div>
    </>
  );
}
