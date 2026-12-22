import { randomUUID } from "node:crypto";
import { crimeAction } from "@/app/actions";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { itemArt } from "@/art";
import { crimeChanceBp, crimesOf, type CrimeKind } from "@/game/crime";
import { formatChance, formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

const TEXT = {
  crime: { title: "Misdaad", button: "Plegen", next: "Volgende misdaad over ", intro: "Kies een misdaad. Je kans groeit met elke poging op dezelfde misdaad. Mislukt het, dan kun je in de gevangenis komen." },
  kidnap: { title: "Gijzelen", button: "Gijzelen", next: "Volgende gijzeling over ", intro: "Kies een doelwit. De opbrengst en rangvordering zijn hoger dan bij een misdaad, de kans is kleiner." },
};

export async function CrimeScreen({ kind }: { kind: CrimeKind }) {
  const t = TEXT[kind];
  const { player } = await requireSession();
  const [overview, stats] = await Promise.all([
    getOverview(player.id),
    db.crimeStat.findMany({ where: { playerId: player.id } }),
  ]);
  const wait = Math.max(overview.readyAt(kind) ?? 0, overview.jail?.until ?? 0);
  return (
    <>
      <PageTitle scene={kind === "crime" ? "misdaad" : "gijzelen"} title={t.title}>
        {t.intro}
      </PageTitle>
      <ActionForm action={crimeAction}>
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="key" value={randomUUID()} />
        {wait > 0 && (
          <p className="text-mist">
            {overview.jail ? "Je zit vast. Verder over " : t.next}
            <strong className="text-tekst">
              <Countdown key={wait} until={wait} now={overview.now} done="een moment" />
            </strong>
          </p>
        )}
        <Panel flush>
          <ul className="divide-y divide-lijn/60">
            {crimesOf(kind).map((crime) => {
              const stat = stats.find((s) => s.crimeId === crime.id) ?? { attempts: 0, successes: 0 };
              const chance = crimeChanceBp(crime, stat);
              return (
                <li key={crime.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
                  <Art svg={itemArt(crime.id)} className="h-12 w-20 rounded bg-water sm:h-16 sm:w-28" />
                  <div className="min-w-40 flex-1">
                    <p className="font-semibold">{crime.name}</p>
                    <p className="text-sm text-mist">
                      {formatMoney(crime.reward.min)} tot {formatMoney(crime.reward.max)}
                      {stat.attempts > 0 && ` · ${formatNumber(stat.successes)} van ${formatNumber(stat.attempts)} gelukt`}
                    </p>
                    <div className="mt-2 h-1 max-w-64 rounded bg-staal" aria-hidden="true">
                      <div className="h-full rounded bg-lamp" style={{ width: `${chance / 100}%` }} />
                    </div>
                  </div>
                  <p className="ml-auto w-16 text-right text-lg font-semibold">
                    <span className="sr-only">Kans </span>
                    {formatChance(chance)}
                  </p>
                  <Submit name="crimeId" value={crime.id} disabled={wait > 0} aria-label={`${t.button}: ${crime.name}`}>
                    {t.button}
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
