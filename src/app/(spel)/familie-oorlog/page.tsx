import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { Countdown } from "@/components/countdown";
import { ActionForm, Field, Submit } from "@/components/forms";
import { NoFamily } from "@/components/no-family";
import { PageTitle, Panel } from "@/components/ui";
import { FAMILY_WAR } from "@/config/balance";
import { may } from "@/game/family";
import { formatDateTime, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { membershipOf } from "@/server/family";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Oorlog" };

export default async function War() {
  const { player } = await requireSession();
  const mine = await membershipOf(player.id);
  if (!mine) return <NoFamily />;
  const [o, targets, log] = await Promise.all([
    getOverview(player.id),
    db.family.findMany({ where: { endedAt: null, id: { not: mine.familyId } }, orderBy: { walls: "asc" }, take: 100 }),
    db.familyAttack.findMany({ orderBy: { id: "desc" }, take: 20, include: { attacker: { select: { name: true } }, defender: { select: { name: true } } } }),
  ]);
  const wait = Math.max(o.readyAt("familyWar") ?? 0, o.jail?.until ?? 0);
  const per = FAMILY_WAR.bulletsPer;
  return (
    <>
      <PageTitle scene="oorlog" title="Oorlog">
        Kogels slopen eerst muren, dan huizen, aandelen en energie. Is alles op, dan valt de familie en krijgt jouw familie de helft van hun bank.
      </PageTitle>
      <div className="grid gap-5">
        {may(mine.role, "attack") ? (
          <Panel title="Aanvallen">
            <ActionForm action={playAction}>
              <input type="hidden" name="key" value={randomUUID()} />
              <label className="grid gap-1.5 font-medium">
                Familie
                <select name="name" className="veld">
                  {targets.map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name}, {formatNumber(t.walls)} muren{t.newUntil && t.newUntil.getTime() > o.now ? ", nog beschermd" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <Field label="Kogels" name="bullets" inputMode="numeric" required autoComplete="off" hint={`Je hebt er ${formatNumber(o.player.bullets)}. Per muur ${per.walls}, huis ${formatNumber(per.houses)}, aandeel ${per.shares}, energie ${per.energy}.`} />
              <div>
                <Submit name="do" value="familyAttack" disabled={wait > 0 || targets.length === 0}>
                  {wait > 0 ? <Countdown key={wait} until={wait} now={o.now} /> : "Aanvallen"}
                </Submit>
              </div>
            </ActionForm>
          </Panel>
        ) : (
          <p className="text-mist">Alleen owner, leader en manager kunnen aanvallen.</p>
        )}
        <Panel title="Oorlogslog" flush>
          {log.length === 0 ? (
            <p className="p-4 text-mist">Het is nog rustig.</p>
          ) : (
            <table className="tabel">
              <tbody>
                {log.map((l) => (
                  <tr key={String(l.id)}>
                    <td className="whitespace-nowrap text-mist">{formatDateTime(l.createdAt)}</td>
                    <td>
                      {l.attacker.name} tegen {l.defender.name}
                    </td>
                    <td className={l.fallen ? "text-slecht" : ""}>{l.fallen ? "Gevallen" : l.damage}</td>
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
