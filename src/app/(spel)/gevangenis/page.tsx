import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { formatChance, formatMoney } from "@/game/format";
import { breakoutChanceBp, breakoutExperience, breakoutRank, buyoutPrice } from "@/game/jail";
import { rankProgress } from "@/game/ranks";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Gevangenis" };

export default async function Jail() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const exp = breakoutExperience(o.player.breakoutBp, o.player.breakoutAt?.getTime() ?? null, o.now);
  const inside = await db.jailStay.findMany({
    where: { until: { gt: new Date(o.now) } },
    include: { player: { select: { name: true, rankPoints: true } } },
    orderBy: { until: "desc" },
    take: 100,
  });
  return (
    <>
      <PageTitle scene="gevangenis" title="Gevangenis">
        {o.jail ? (
          <>
            Je zit vast voor: {o.jail.reason}. Nog <Countdown key={o.jail.until} until={o.jail.until} now={o.now} done="even" />.
          </>
        ) : (
          `Help een ander eruit. Je kans is ${formatChance(breakoutChanceBp(exp))}, je hebt uitbreekrang ${breakoutRank(exp)} van 7. Mislukt het, dan zit je zelf vast.`
        )}
      </PageTitle>
      <ActionForm action={playAction}>
      <input type="hidden" name="key" value={randomUUID()} />
      <Panel title="Wie zit er vast" flush>
        {inside.length === 0 ? (
          <p className="p-4 text-mist">De cellen zijn leeg.</p>
        ) : (
          <table className="tabel">
            <thead>
              <tr>
                <th>Speler</th>
                <th>Rang</th>
                <th>Reden</th>
                <th className="text-right">Vrij over</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {inside.map((stay) => (
                <tr key={String(stay.id)}>
                  <td>
                    <Link href={`/speler/${stay.player.name}`} className="link">
                      {stay.player.name}
                    </Link>
                  </td>
                  <td>{rankProgress(stay.player.rankPoints).name}</td>
                  <td>{stay.reason}</td>
                  <td className="text-right">
                    <Countdown key={stay.until.getTime()} until={stay.until.getTime()} now={o.now} done="Vrij" />
                  </td>
                  <td>
                    {stay.playerId !== player.id && !o.jail && (
                      <div className="flex justify-end gap-2">
                        <Submit name="do" value={`breakout:${stay.playerId}`}>Uitbreken</Submit>
                        <Submit name="do" value={`buyout:${stay.playerId}`} quiet>
                          {formatMoney(buyoutPrice((stay.until.getTime() - o.now) / 1_000))}
                        </Submit>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      </ActionForm>
    </>
  );
}
