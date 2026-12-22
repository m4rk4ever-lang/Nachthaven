import type { Metadata } from "next";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { PageTitle, Panel } from "@/components/ui";
import { COOLDOWNS, CRIMES, PLAYER_TYPES, RANKS, type CooldownAction } from "@/config/balance";
import { formatDateTime, formatDuration, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Hoofdkwartier" };

export default async function Headquarters() {
  const { player } = await requireSession();
  const [o, stats, recent] = await Promise.all([
    getOverview(player.id),
    db.crimeStat.findMany({ where: { playerId: player.id } }),
    db.crimeAttempt.findMany({ orderBy: { id: "desc" }, take: 8, include: { player: { select: { name: true } } } }),
  ]);
  const rank = RANKS[o.rank.index]!;
  return (
    <>
      <PageTitle title="Hoofdkwartier">
        {player.name}, {PLAYER_TYPES[player.type].name}
      </PageTitle>
      <div className="grid gap-5">
        <Panel title="Rang">
          <div className="flex justify-between gap-4">
            <span className="font-semibold">{o.rank.name}</span>
            <span className="text-mist">{o.rank.next ?? "Hoogste rang"}</span>
          </div>
          <div
            className="my-2.5 h-2 rounded bg-staal"
            role="progressbar"
            aria-label="Voortgang naar de volgende rang"
            aria-valuenow={o.rank.percent}
          >
            <div className="h-full rounded bg-lamp" style={{ width: `${o.rank.percent}%` }} />
          </div>
          <p className="text-sm text-mist">
            {o.rank.percent}% · Meenemen: {rank.drink} drank, {rank.drugs} drugs · Power {formatNumber(o.player.power)}
          </p>
        </Panel>
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Panel title="Wachttijden" flush>
            <table className="tabel">
              <tbody>
                {Object.entries(COOLDOWNS).map(([id, c]) => {
                  const ready = o.readyAt(id as CooldownAction);
                  return (
                    <tr key={id} className={c.phase > 1 ? "text-mist" : ""}>
                      <td>{c.name}</td>
                      <td className="text-right">
                        {c.phase > 1 ? (
                          `Komt later (${formatDuration(c.seconds)})`
                        ) : ready ? (
                          <Countdown key={ready} until={ready} now={o.now} />
                        ) : (
                          <Link href="/misdaad" className="text-goed">
                            Klaar
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
          <Panel title="Pogingen" flush>
            <table className="tabel">
              <thead>
                <tr>
                  <th>Misdaad</th>
                  <th className="text-right">Gelukt</th>
                  <th className="text-right">Totaal</th>
                </tr>
              </thead>
              <tbody>
                {CRIMES.map((crime) => {
                  const stat = stats.find((s) => s.crimeId === crime.id);
                  return (
                    <tr key={crime.id}>
                      <td>{crime.name}</td>
                      <td className="text-right">{formatNumber(stat?.successes ?? 0)}</td>
                      <td className="text-right">{formatNumber(stat?.attempts ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </div>
        <Panel title="Op straat" flush>
          <table className="tabel">
            <tbody>
              {recent.map((r) => (
                <tr key={String(r.id)}>
                  <td className="whitespace-nowrap text-mist">{formatDateTime(r.createdAt).slice(-5)}</td>
                  <td className="w-full">
                    <Link href={`/speler/${r.player.name}`} className="link">
                      {r.player.name}
                    </Link>
                    <span className="text-mist"> · {CRIMES.find((c) => c.id === r.crimeId)?.name ?? r.crimeId}</span>
                  </td>
                  <td className={`text-right ${r.success ? "text-goed" : r.jailed ? "text-slecht" : "text-mist"}`}>
                    {r.success ? "Gelukt" : r.jailed ? "Gepakt" : "Mislukt"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </>
  );
}
