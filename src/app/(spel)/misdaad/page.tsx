import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { crimeAction } from "@/app/actions";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { CRIMES } from "@/config/balance";
import { crimeChanceBp } from "@/game/crime";
import { formatChance, formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Misdaad" };

export default async function Crime() {
  const { player } = await requireSession();
  const [overview, stats] = await Promise.all([
    getOverview(player.id),
    db.crimeStat.findMany({ where: { playerId: player.id } }),
  ]);
  const wait = Math.max(overview.readyAt("crime") ?? 0, overview.jail?.until ?? 0);
  return (
    <>
      <PageTitle title="Misdaad">
        Kies een misdaad. Je kans groeit met elke poging op dezelfde misdaad. Mislukt het, dan kun je in de gevangenis komen.
      </PageTitle>
      <ActionForm action={crimeAction}>
        <input type="hidden" name="key" value={randomUUID()} />
        {wait > 0 && (
          <p className="text-mist">
            {overview.jail ? "Je zit vast. Verder over " : "Volgende misdaad over "}
            <strong className="text-tekst">
              <Countdown key={wait} until={wait} now={overview.now} done="een moment" />
            </strong>
          </p>
        )}
        <Panel flush>
          <ul className="divide-y divide-lijn/60">
            {CRIMES.map((crime) => {
              const stat = stats.find((s) => s.crimeId === crime.id) ?? { attempts: 0, successes: 0 };
              const chance = crimeChanceBp(crime, stat);
              return (
                <li key={crime.id} className="flex items-center gap-4 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{crime.name}</p>
                    <p className="text-sm text-mist">
                      {formatMoney(crime.reward.min)} tot {formatMoney(crime.reward.max)}
                      {stat.attempts > 0 && ` · ${formatNumber(stat.successes)} van ${formatNumber(stat.attempts)} gelukt`}
                    </p>
                    <div className="mt-2 h-1 max-w-64 rounded bg-staal" aria-hidden="true">
                      <div className="h-full rounded bg-lamp" style={{ width: `${chance / 100}%` }} />
                    </div>
                  </div>
                  <p className="w-14 text-right text-lg font-semibold">
                    <span className="sr-only">Kans </span>
                    {formatChance(chance)}
                  </p>
                  <Submit name="crimeId" value={crime.id} disabled={wait > 0} aria-label={`Plegen: ${crime.name}`}>
                    Plegen
                  </Submit>
                </li>
              );
            })}
          </ul>
        </Panel>
      </ActionForm>
    </>
  );
}
