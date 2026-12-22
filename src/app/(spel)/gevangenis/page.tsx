import type { Metadata } from "next";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { PageTitle, Panel } from "@/components/ui";
import { rankProgress } from "@/game/ranks";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Gevangenis" };

export default async function Jail() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const inside = await db.jailStay.findMany({
    where: { until: { gt: new Date(o.now) } },
    include: { player: { select: { name: true, rankPoints: true } } },
    orderBy: { until: "desc" },
    take: 100,
  });
  return (
    <>
      <PageTitle title="Gevangenis">
        {o.jail ? (
          <>
            Je zit vast voor: {o.jail.reason}. Nog <Countdown key={o.jail.until} until={o.jail.until} now={o.now} done="even" />.
          </>
        ) : (
          "Je bent vrij. Uitbreken en uitkopen komen in fase 2."
        )}
      </PageTitle>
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
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
