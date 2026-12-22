import type { Metadata } from "next";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { PageTitle, Panel, PlayerLink } from "@/components/ui";
import { COOLDOWNS, CRIMES, KIDNAPS, PLAYER_TYPES, RANKS, type CooldownAction } from "@/config/balance";
import { SITE } from "@/config/site";
import { nextSteps, passiveIncome } from "@/game/advice";
import { wagePerMember } from "@/game/family";
import { formatDateTime, formatDuration, formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { estateOf } from "@/server/estate";
import { membershipOf } from "@/server/family";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Hoofdkwartier" };

const ACTIVITIES: Record<string, string> = {
  ...Object.fromEntries([...CRIMES, ...KIDNAPS.map((k) => ({ ...k, name: `Gijzeling: ${k.name}` }))].map((c) => [c.id, c.name])),
  auto: "Auto stelen",
};
const LINKS: Record<string, string> = { crime: "/misdaad", stealCar: "/auto-stelen", kidnap: "/gijzelen", pimp: "/pimpen", travel: "/reizen", attack: "/powerlijst", range: "/kogels", shoot: "/moord", hide: "/veiligheid", familyWar: "/familie-oorlog", heroicDungeon: "/groepsmisdaad?soort=DUNGEON", highwayRobbery: "/groepsmisdaad?soort=HIGHWAY", organizedCrime: "/groepsmisdaad?soort=ORGANIZED" };

export default async function Headquarters() {
  const { player } = await requireSession();
  const [o, stats, recent] = await Promise.all([
    getOverview(player.id),
    db.crimeStat.findMany({ where: { playerId: player.id } }),
    db.crimeAttempt.findMany({ orderBy: { id: "desc" }, take: 8, include: { player: { select: { name: true } } } }),
  ]);
  const fights = await db.combatLog.findMany({
    where: { kind: { not: "POLICE" } },
    orderBy: { id: "desc" },
    take: 6,
    include: { attacker: { select: { name: true } }, target: { select: { name: true } } },
  });
  const onMe = await db.combatLog.findMany({
    where: { targetId: player.id, createdAt: { gt: new Date(o.now - 86_400_000) } },
    orderBy: { id: "desc" },
    take: 6,
    include: { attacker: { select: { name: true } } },
  });
  const [pimp, member] = await Promise.all([db.pimpState.findUnique({ where: { playerId: player.id } }), membershipOf(player.id)]);
  const mates = member ? await db.familyMember.count({ where: { familyId: member.familyId } }) : 0;
  const position = {
    rankPoints: o.player.rankPoints, cash: o.cash, bank: o.bank, street: pimp?.street ?? 0, windows: pimp?.windows ?? 0,
    wage: member ? wagePerMember(member.family.shares, member.family.wagePerShare, mates) : null, power: o.player.power, home: o.player.home, owned: o.owned,
    ...(await estateOf(player.id)),
  };
  const income = passiveIncome(position);
  const rank = RANKS[o.rank.index]!;
  return (
    <>
      <PageTitle scene="hoofdkwartier" title="Hoofdkwartier">
        {player.name}, {PLAYER_TYPES[player.type].name}
      </PageTitle>
      {onMe.length > 0 && (
        <div className="mb-5 grid gap-1 border-l-2 border-slecht bg-kade px-4 py-3">
          <p className="font-semibold">Tegen jou, afgelopen 24 uur</p>
          {onMe.map((f) => (
            <p key={String(f.id)} className="text-sm">
              {formatDateTime(f.createdAt).slice(-5)} <PlayerLink name={f.attacker.name} />{" "}
              {f.kind === "MURDER" ? (f.success ? "vermoordde je" : "schoot op je, je leeft nog") : f.success ? `stal ${formatMoney(f.amount)}` : "viel je aan, zonder succes"}
            </p>
          ))}
        </div>
      )}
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
        <Panel title="Je imperium">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ["Vast inkomen per uur", formatMoney(income.total)],
              ["Pimpen", formatMoney(income.pimp)],
              ["Uurloon familie", formatMoney(income.wage)],
              ["Spots en land", formatMoney(income.estate)],
              ["Vermogen", formatMoney(o.cash + o.bank)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-mist">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-4 grid gap-2 border-t border-lijn pt-4">
            {nextSteps(position).map((s) => (
              <li key={s.text}>
                <Link href={`/${s.path}`} className="hover:text-lamp">
                  {s.text}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Panel title="Wachttijden" flush>
            <table className="tabel">
              <tbody>
                {Object.entries(COOLDOWNS).map(([id, c]) => {
                  const ready = o.readyAt(id as CooldownAction);
                  return (
                    <tr key={id} className={c.phase > SITE.phase ? "text-mist" : ""}>
                      <td>{c.name}</td>
                      <td className="text-right">
                        {c.phase > SITE.phase ? (
                          `Komt later (${formatDuration(c.seconds)})`
                        ) : ready ? (
                          <Countdown key={ready} until={ready} now={o.now} />
                        ) : (
                          <Link href={LINKS[id] ?? "/misdaad"} className="text-goed">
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
                {Object.entries(ACTIVITIES).map(([id, name]) => {
                  const stat = stats.find((s) => s.crimeId === id);
                  return (
                    <tr key={id}>
                      <td>{name}</td>
                      <td className="text-right">{formatNumber(stat?.successes ?? 0)}</td>
                      <td className="text-right">{formatNumber(stat?.attempts ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </div>
        {fights.length > 0 && (
          <Panel title="Aanvallen" flush>
            <table className="tabel">
              <tbody>
                {fights.map((f) => (
                  <tr key={String(f.id)}>
                    <td className="whitespace-nowrap text-mist">{formatDateTime(f.createdAt).slice(-5)}</td>
                    <td className="w-full">
                      <PlayerLink name={f.attacker.name} /> {f.kind === "MURDER" ? (f.success ? "vermoordde" : "schoot op") : f.success ? "beroofde" : "viel aan"} {f.target && <PlayerLink name={f.target.name} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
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
                    <span className="text-mist"> · {ACTIVITIES[r.crimeId] ?? r.crimeId}</span>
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
