import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { attackChanceBp } from "@/game/combat";
import { formatChance, formatDateTime, formatMoney, formatNumber } from "@/game/format";
import { rankProgress } from "@/game/ranks";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Powerlijst" };

export default async function PowerList() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const select = { id: true, name: true, power: true, rankPoints: true, newcomerUntil: true, protectedUntil: true, hiddenUntil: true };
  const [above, below, ahead, log] = await Promise.all([
    db.player.findMany({ where: { power: { gte: o.player.power }, id: { not: player.id } }, orderBy: [{ power: "asc" }, { id: "asc" }], take: 5, select }),
    db.player.findMany({ where: { power: { lt: o.player.power } }, orderBy: [{ power: "desc" }, { id: "asc" }], take: 30, select }),
    db.player.count({ where: { power: { gte: o.player.power }, id: { not: player.id } } }),
    db.combatLog.findMany({
      where: { kind: { not: "POLICE" }, OR: [{ attackerId: player.id }, { targetId: player.id }] },
      orderBy: { id: "desc" },
      take: 10,
      include: { attacker: { select: { name: true } }, target: { select: { name: true } } },
    }),
  ]);
  const wait = Math.max(o.readyAt("attack") ?? 0, o.jail?.until ?? 0);
  const rows = [...above.reverse(), { ...o.player, me: true }, ...below];
  const state = (p: (typeof rows)[number]) => {
    const on = (d: Date | null) => d && d.getTime() > o.now;
    return on(p.newcomerUntil) ? "Nieuwkomer" : on(p.protectedUntil) ? "Beschermd" : on(p.hiddenUntil) ? "Ondergedoken" : null;
  };
  return (
    <>
      <PageTitle scene="aanval" title="Powerlijst">
        Je staat op plaats {formatNumber(ahead + 1)}. Met Attack steel je contant geld van spelers onder je. Meer power koop je in de{" "}
        <Link href="/winkel" className="link">
          winkel
        </Link>
        .
      </PageTitle>
      <div className="grid gap-5">
        <ActionForm action={playAction}>
          <input type="hidden" name="key" value={randomUUID()} />
          {wait > 0 && (
            <p className="text-mist">
              Volgende Attack over <Countdown key={wait} until={wait} now={o.now} done="een moment" />
            </p>
          )}
          <Panel flush>
            <table className="tabel">
              <thead>
                <tr>
                  <th>Speler</th>
                  <th>Rang</th>
                  <th className="text-right">Power</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const mine = p.id === player.id;
                  const busy = state(p);
                  return (
                    <tr key={p.id} className={mine ? "bg-staal font-semibold text-lamp" : ""}>
                      <td>
                        <Link href={`/speler/${p.name}`}>{p.name}</Link>
                      </td>
                      <td>{rankProgress(p.rankPoints).name}</td>
                      <td className="text-right">{formatNumber(p.power)}</td>
                      <td className="text-right">
                        {!mine && p.power < o.player.power &&
                          (busy ? (
                            <span className="text-mist">{busy}</span>
                          ) : (
                            <Submit name="do" value={`attack:${p.name}`} disabled={wait > 0} aria-label={`Attack: ${p.name}`}>
                              Attack {formatChance(attackChanceBp(o.player.power, p.power))}
                            </Submit>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </ActionForm>
        <Panel title="Jouw log" flush>
          {log.length === 0 ? (
            <p className="p-4 text-mist">Nog geen aanvallen.</p>
          ) : (
            <table className="tabel">
              <tbody>
                {log.map((l) => (
                  <tr key={String(l.id)}>
                    <td className="whitespace-nowrap text-mist">{formatDateTime(l.createdAt)}</td>
                    <td>
                      {l.attacker.name} {l.kind === "MURDER" ? "schoot op" : "viel aan"}: {l.target?.name}
                    </td>
                    <td>{l.success ? "Gelukt" : "Mislukt"}</td>
                    <td className="text-right">{formatMoney(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </>
  );
}
