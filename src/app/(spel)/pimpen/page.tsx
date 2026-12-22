import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { Countdown } from "@/components/countdown";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { PIMP } from "@/config/balance";
import { formatMoney, formatNumber } from "@/game/format";
import { pimpIncome, pimpLimit } from "@/game/trade";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Pimpen" };

export default async function Pimp() {
  const { player } = await requireSession();
  const [o, found] = await Promise.all([getOverview(player.id), db.pimpState.findUnique({ where: { playerId: player.id } })]);
  const state = found ?? { street: 0, windows: 0, settledAt: new Date(o.now) };
  const { income, cost } = pimpIncome(state.street, state.windows, state.settledAt.getTime(), o.now);
  const wait = Math.max(o.readyAt("pimp") ?? 0, o.jail?.until ?? 0);
  const total = state.street + state.windows;
  const limit = pimpLimit(o.player.rankPoints);
  const facts = [
    ["Op straat", `${formatNumber(state.street)}, ${formatMoney(PIMP.streetIncome)} per uur`],
    ["Achter het raam", `${formatNumber(state.windows)}, ${formatMoney(PIMP.windowIncome - PIMP.windowCost)} per uur na kosten`],
    ["Totaal", `${formatNumber(total)} van ${formatNumber(limit)} voor jouw rang`],
    ["Klaar om op te halen", formatMoney(income - cost)],
  ];
  return (
    <>
      <PageTitle title="Pimpen">
        Alle personen zijn volwassen. Je krijgt inkomen per heel uur. Na {PIMP.maxHours} uur loopt het niet verder op.
      </PageTitle>
      <div className="grid gap-5">
        <Panel>
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <dl className="grid gap-4 sm:grid-cols-2">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-sm text-mist">{k}</dt>
                  <dd className="font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap items-center gap-3">
              <Submit name="do" value="pimp" disabled={wait > 0 || total >= limit}>
                Pimpen
              </Submit>
              <Submit name="do" value="collect" quiet disabled={!!o.jail || income === 0n}>
                Inkomen ophalen
              </Submit>
              {wait > 0 && (
                <span className="text-mist">
                  Weer over <Countdown key={wait} until={wait} now={o.now} done="een moment" />
                </span>
              )}
            </div>
          </ActionForm>
        </Panel>
        <Panel title="Verdelen">
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <Field key={state.windows} label="Aantal achter het raam" name="windows" inputMode="numeric" defaultValue={state.windows} hint={`Van de ${formatNumber(total)} personen.`} />
            <div>
              <Submit name="do" value="windows" disabled={!!o.jail || total === 0}>
                Opslaan
              </Submit>
            </div>
          </ActionForm>
        </Panel>
      </div>
    </>
  );
}
