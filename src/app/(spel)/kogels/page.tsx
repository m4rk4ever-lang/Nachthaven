import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { itemArt } from "@/art";
import { Countdown } from "@/components/countdown";
import { ActionForm, Field, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { FACTORY, MURDER, RANGE } from "@/config/balance";
import { formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Kogels" };

export default async function Bullets() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const stock = (await db.bulletFactory.findUnique({ where: { country: o.player.country } }))?.stock ?? 0;
  const wait = Math.max(o.readyAt("range") ?? 0, o.jail?.until ?? 0);
  const most = Math.min(stock, Number(o.cash / FACTORY.price));
  return (
    <>
      <PageTitle scene="kogels" title="Kogels">Je hebt {formatNumber(o.player.bullets)} kogels.</PageTitle>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title={`Kogelfabriek in ${o.player.country}`}>
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <Art svg={itemArt("kogels")} className="h-20 rounded bg-water" />
            <p className="text-sm text-mist">
              Op voorraad: {formatNumber(stock)}. {formatMoney(FACTORY.price)} per kogel. Elke 5 minuten komen er {FACTORY.perRound} bij.
            </p>
            <Field key={most} label="Aantal" name="amount" inputMode="numeric" required defaultValue={Math.min(most, 100) || ""} />
            <Submit name="do" value="bullets" disabled={!!o.jail || most < 1}>
              Kopen
            </Submit>
          </ActionForm>
        </Panel>
        <Panel title="Schietbaan">
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <p>
              Moordervaring: <strong>{o.player.murderBp / 100}%</strong>
            </p>
            <p className="text-sm text-mist">
              Eén keer oefenen kost {RANGE.bullets} kogels en {formatMoney(RANGE.price)}, en geeft {RANGE.gainBp / 100} procentpunt ervaring. Bij 100% heb
              je de helft van de kogels nodig.
            </p>
            <Submit name="do" value="range" disabled={wait > 0 || o.player.murderBp >= MURDER.maxExperienceBp || o.player.bullets < RANGE.bullets || o.cash < RANGE.price}>
              {wait > 0 ? <Countdown key={wait} until={wait} now={o.now} /> : "Oefenen"}
            </Submit>
          </ActionForm>
        </Panel>
      </div>
    </>
  );
}
