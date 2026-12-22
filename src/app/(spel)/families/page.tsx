import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { FAMILY, RANKS } from "@/config/balance";
import { maxMembers } from "@/game/family";
import { formatDate, formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { membershipOf } from "@/server/family";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Alle families" };

export default async function Families() {
  const { player } = await requireSession();
  const [mine, families, applied] = await Promise.all([
    membershipOf(player.id),
    db.family.findMany({ where: { endedAt: null }, include: { _count: { select: { members: true } } }, orderBy: [{ walls: "desc" }, { name: "asc" }], take: 100 }),
    db.familyApplication.findMany({ where: { playerId: player.id } }),
  ]);
  return (
    <>
      <PageTitle scene="familie" title="Alle families">Een familie bouwt samen, betaalt uurloon en voert oorlog.</PageTitle>
      <div className="grid gap-5">
        <ActionForm action={playAction}>
          <input type="hidden" name="key" value={randomUUID()} />
          <Panel flush>
            {families.length === 0 ? (
              <p className="p-4 text-mist">Er zijn nog geen families.</p>
            ) : (
              <table className="tabel">
                <thead>
                  <tr>
                    <th>Familie</th>
                    <th className="text-right">Leden</th>
                    <th className="text-right">Muren</th>
                    <th className="hidden sm:table-cell">Sinds</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {families.map((f) => (
                    <tr key={f.id} className={f.id === mine?.familyId ? "bg-staal font-semibold text-lamp" : ""}>
                      <td>
                        {f.name}
                        {f.isBot && <span className="text-mist"> · computerspelers</span>}
                      </td>
                      <td className="text-right">
                        {f._count.members} van {maxMembers(f.houses)}
                      </td>
                      <td className="text-right">{formatNumber(f.walls)}</td>
                      <td className="hidden sm:table-cell">{formatDate(f.createdAt)}</td>
                      <td className="text-right">
                        {!mine &&
                          (applied.some((a) => a.familyId === f.id) ? (
                            <span className="text-mist">Aangemeld</span>
                          ) : (
                            <Submit name="do" value={`familyApply:${f.name}`} aria-label={`Aanmelden bij ${f.name}`}>
                              Aanmelden
                            </Submit>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </ActionForm>
        {!mine && (
          <Panel title="Zelf een familie oprichten">
            <ActionForm action={playAction}>
              <input type="hidden" name="key" value={randomUUID()} />
              <Field
                label="Naam"
                name="name"
                required
                minLength={FAMILY.nameMin}
                maxLength={FAMILY.nameMax}
                autoComplete="off"
                hint={`Kost ${formatMoney(FAMILY.price)} contant. Je moet minimaal ${RANKS[FAMILY.minRankIndex]!.name} zijn.`}
              />
              <div>
                <Submit name="do" value="familyFound">
                  Oprichten
                </Submit>
              </div>
            </ActionForm>
          </Panel>
        )}
      </div>
    </>
  );
}
