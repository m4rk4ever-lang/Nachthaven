import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { ActionForm, Submit } from "@/components/forms";
import { NoFamily } from "@/components/no-family";
import { PageTitle, Panel, PlayerLink } from "@/components/ui";
import { FAMILY, FAMILY_RIGHTS, FAMILY_ROLE_NAMES, FAMILY_ROLES, type FamilyRoleId } from "@/config/balance";
import { maxMembers, may, outranks, wagePerMember } from "@/game/family";
import { formatMoney, formatNumber } from "@/game/format";
import { rankProgress } from "@/game/ranks";
import { db } from "@/server/db";
import { membershipOf } from "@/server/family";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Familie" };

export default async function FamilyPage() {
  const { player } = await requireSession();
  const mine = await membershipOf(player.id);
  if (!mine) return <NoFamily />;
  const { family, role } = mine;
  const who = { select: { name: true, rankPoints: true, power: true } };
  const [members, applications] = await Promise.all([
    db.familyMember.findMany({ where: { familyId: family.id }, include: { player: who }, orderBy: [{ role: "asc" }, { joinedAt: "asc" }] }),
    may(role, "recruit") ? db.familyApplication.findMany({ where: { familyId: family.id }, include: { player: who }, take: 50 }) : [],
  ]);
  const facts = [
    ["Familiebank", formatMoney(family.account!.balance)],
    ["Energie", formatNumber(family.energy)],
    ["Uurloon per lid", formatMoney(wagePerMember(family.shares, family.wagePerShare, members.length))],
    ["Muren", formatNumber(family.walls)],
    ["Huizen", formatNumber(family.houses)],
    ["Aandelen", formatNumber(family.shares)],
  ];
  const canGive = (to: FamilyRoleId) => outranks(role, to) || (role === "OWNER" && to === "OWNER");
  return (
    <>
      <PageTitle scene="familie" title={family.name}>
        Jouw rol: {FAMILY_ROLE_NAMES[role]}. {family.lastHour && `Laatste uur: ${family.lastHour}`}
      </PageTitle>
      <div className="grid gap-5">
        <Panel>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-mist">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {family.bio && <p className="mt-4 border-t border-lijn pt-4 break-words whitespace-pre-wrap">{family.bio}</p>}
        </Panel>
        {applications.length > 0 && (
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <Panel title="Aanmeldingen" flush>
              <table className="tabel">
                <tbody>
                  {applications.map((a) => (
                    <tr key={a.playerId}>
                      <td><PlayerLink name={a.player.name} /></td>
                      <td>{rankProgress(a.player.rankPoints).name}</td>
                      <td>
                        <div className="flex justify-end gap-2">
                          <Submit name="do" value={`familyAccept:${a.playerId}`}>Aannemen</Submit>
                          <Submit name="do" value={`familyReject:${a.playerId}`} quiet>Afwijzen</Submit>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </ActionForm>
        )}
        <ActionForm action={playAction}>
          <input type="hidden" name="key" value={randomUUID()} />
          <Panel title={`Leden, ${members.length} van ${maxMembers(family.houses)}`} flush>
            <table className="tabel">
              <tbody>
                {members.map((m) => {
                  const lower = outranks(role, m.role);
                  return (
                    <tr key={m.playerId} className={m.playerId === player.id ? "text-lamp" : ""}>
                      <td className="font-semibold">
                        <PlayerLink name={m.player.name} />
                      </td>
                      <td>{rankProgress(m.player.rankPoints).name}</td>
                      <td>
                        {lower && may(role, "roles") ? (
                          <div className="flex gap-2">
                            <select key={m.role} name={`role-${m.playerId}`} defaultValue={m.role} aria-label={`Rol van ${m.player.name}`} className="veld !w-32 !py-1.5">
                              {FAMILY_ROLES.filter(canGive).map((r) => (
                                <option key={r} value={r}>
                                  {FAMILY_ROLE_NAMES[r]}
                                </option>
                              ))}
                            </select>
                            <Submit name="do" value={`familyRole:${m.playerId}`} quiet>
                              Geven
                            </Submit>
                          </div>
                        ) : (
                          FAMILY_ROLE_NAMES[m.role]
                        )}
                      </td>
                      <td className="text-right">
                        {lower && may(role, "kick") && (
                          <Submit name="do" value={`familyKick:${m.playerId}`} quiet aria-label={`Verwijderen: ${m.player.name}`}>
                            Verwijderen
                          </Submit>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </ActionForm>
        {may(role, "profile") && (
          <Panel title="Familieprofiel">
            <ActionForm action={playAction}>
              <input type="hidden" name="key" value={randomUUID()} />
              <textarea key={family.bio} name="bio" aria-label="Familieprofiel" rows={4} maxLength={FAMILY.bioMax} defaultValue={family.bio} className="veld" />
              <div>
                <Submit name="do" value="familyBio">Opslaan</Submit>
              </div>
            </ActionForm>
          </Panel>
        )}
        <Panel title="Wie mag wat" flush>
          <table className="tabel">
            <tbody>
              {Object.values(FAMILY_RIGHTS).map((right) => (
                <tr key={right.name}>
                  <td className="font-semibold">{right.name}</td>
                  <td className="text-mist">{right.roles.map((r) => FAMILY_ROLE_NAMES[r]).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <ActionForm action={playAction}>
          <input type="hidden" name="key" value={randomUUID()} />
          <div>
            {role === "OWNER" ? (
              <Submit name="do" value="familyDisband" quiet>Familie opheffen</Submit>
            ) : (
              <Submit name="do" value="familyLeave" quiet>Familie verlaten</Submit>
            )}
          </div>
        </ActionForm>
      </div>
    </>
  );
}
