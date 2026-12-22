import type { Metadata } from "next";
import { PageTitle, Panel } from "@/components/ui";
import { RANKS } from "@/config/balance";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Rangen" };

export default async function Ranks() {
  const { player } = await requireSession();
  const { rank } = await getOverview(player.id);
  return (
    <>
      <PageTitle scene="rangen" title="Rangen">Een hogere rang laat je meer drank en drugs meenemen. Je stijgt door geslaagde misdaden.</PageTitle>
      <Panel flush>
        <table className="tabel">
          <thead>
            <tr>
              <th>Rang</th>
              <th className="text-right">Drank</th>
              <th className="text-right">Drugs</th>
              <th className="text-right">Eerpunten per week</th>
              <th className="text-right">Moordpunten</th>
            </tr>
          </thead>
          <tbody>
            {RANKS.map((r, i) => (
              <tr key={r.name} className={i === rank.index ? "bg-staal font-semibold text-lamp" : ""}>
                <td>
                  {r.name}
                  {i === rank.index && " (jij)"}
                </td>
                <td className="text-right">{r.drink}</td>
                <td className="text-right">{r.drugs}</td>
                <td className="text-right">{r.honorPerWeek}</td>
                <td className="text-right">{r.murderPoints}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </>
  );
}
