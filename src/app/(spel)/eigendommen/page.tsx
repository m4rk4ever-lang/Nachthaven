import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { itemArt } from "@/art";
import { BuyControl } from "@/components/buy-control";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { MATERIALS, PROPERTIES, PROPERTY, SHOP } from "@/config/balance";
import { materialOf } from "@/game/estate";
import { formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Eigendommen" };

export default async function Properties() {
  const { player } = await requireSession();
  const [o, mine] = await Promise.all([getOverview(player.id), db.property.findMany({ where: { playerId: player.id } })]);
  const grid = "grid gap-4 sm:grid-cols-2 lg:grid-cols-4";
  return (
    <>
      <PageTitle scene="eigendommen" title="Eigendommen">
        Elke {PROPERTY.upgradeHours} uur kun je upgraden met {PROPERTY.itemsPerLevel} voorwerpen. Op level {PROPERTY.maxLevel} wordt het eigendom verkocht, krijg je de beloning en begin je weer op level 0.
      </PageTitle>
      <ActionForm action={playAction} className="grid gap-5">
        <input type="hidden" name="key" value={randomUUID()} />
        <Panel title="Panden">
          <ul className={grid}>
            {PROPERTIES.map((p) => {
              const own = mine.find((x) => x.kind === p.id);
              const material = materialOf(p.material)!;
              const have = o.owned(material.id);
              const waiting = own && own.readyAt.getTime() > o.now;
              return (
                <li key={p.id} className="grid content-between gap-3 rounded border border-lijn bg-water p-3">
                  <Art svg={itemArt(p.id)} className="h-24" />
                  <div className="text-sm text-mist">
                    <p className="text-base font-semibold text-tekst">{p.name}</p>
                    {own && (
                      <p className="text-tekst">
                        Level {own.level} van {PROPERTY.maxLevel}
                        {own.sold > 0 && `, ${own.sold}x verkocht`}
                      </p>
                    )}
                    <p>
                      Per level {PROPERTY.itemsPerLevel}x {material.name.toLowerCase()}. Je hebt er {formatNumber(have)}.
                    </p>
                    <p>Beloning {formatMoney(p.reward)}</p>
                  </div>
                  {!own ? (
                    <Submit name="do" value={`propertyBuy:${p.id}`} disabled={!!o.jail || o.cash < p.price} aria-label={`Kopen: ${p.name}`}>
                      {formatMoney(p.price)}
                    </Submit>
                  ) : waiting ? (
                    <p className="text-sm text-mist">
                      Upgraden over <Countdown now={o.now} until={own.readyAt.getTime()} />
                    </p>
                  ) : (
                    <Submit name="do" value={`propertyUp:${p.id}`} disabled={!!o.jail || have < PROPERTY.itemsPerLevel} aria-label={`Upgraden: ${p.name}`}>
                      {own.level + 1 === PROPERTY.maxLevel ? "Upgraden en verkopen" : "Upgraden"}
                    </Submit>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel title="Voorwerpen">
          <p className="mb-4 text-mist">Je vindt ze soms bij een geslaagde misdaad. Op de marktplaats zijn ze vaak goedkoper.</p>
          <ul className={grid}>
            {MATERIALS.map((m) => (
              <li key={m.id} className="grid content-between gap-3 rounded border border-lijn bg-water p-3">
                <Art svg={itemArt(m.id)} className="h-24" />
                <div>
                  <p className="font-semibold">{m.name}</p>
                  <p className="text-sm text-mist">Je hebt er {formatNumber(o.owned(m.id))}.</p>
                </div>
                <BuyControl id={m.id} name={m.name} price={m.price} cash={o.cash} max={SHOP.maxPerPurchase} locked={!!o.jail} action="material" />
              </li>
            ))}
          </ul>
        </Panel>
      </ActionForm>
    </>
  );
}
