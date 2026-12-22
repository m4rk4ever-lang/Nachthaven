import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle, Panel, PlayerLink } from "@/components/ui";
import { BOUNTY } from "@/config/balance";
import { formatMoney } from "@/game/format";
import { openBounties } from "@/server/bounty";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Premielijst" };

export default async function Bounties() {
  const { player } = await requireSession();
  const [o, bounties] = await Promise.all([getOverview(player.id), openBounties(player.id)]);
  return (
    <>
      <PageTitle scene="premies" title="Premielijst">
        Wie het doelwit vermoordt, krijgt de premie. Een premie op jezelf koop je af voor 2x het bedrag.
      </PageTitle>
      <div className="grid gap-5">
        <Panel title="Open premies" flush>
          {bounties.length === 0 ? (
            <p className="p-4 text-mist">Er staan nu geen premies open.</p>
          ) : (
            <ActionForm action={playAction}>
              <input type="hidden" name="key" value={randomUUID()} />
              <table className="tabel">
                <thead>
                  <tr>
                    <th>Doelwit</th>
                    <th className="text-right">Premie</th>
                    <th>Geplaatst door</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {bounties.map((b) => (
                    <tr key={b.id} className={b.onMe ? "text-slecht" : ""}>
                      <td className="font-semibold">{b.onMe ? "Jij" : <PlayerLink name={b.target} />}</td>
                      <td className="text-right">{formatMoney(b.amount)}</td>
                      <td>{b.placer ? <PlayerLink name={b.placer} /> : "Anoniem"}</td>
                      <td>
                        <div className="flex justify-end gap-2">
                          {b.onMe && (
                            <Submit name="do" value={`buyOff:${b.id}`} disabled={!!o.jail}>
                              Afkopen {formatMoney(b.amount * BOUNTY.buyOffTimes)}
                            </Submit>
                          )}
                          {!b.placer && (
                            <Submit name="do" value={`reveal:${b.id}`} quiet disabled={!!o.jail}>
                              Wie? {formatMoney(b.amount * BOUNTY.revealTimes)}
                            </Submit>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ActionForm>
          )}
        </Panel>
        <Panel title="Premie plaatsen">
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <Field label="Doelwit" name="target" required autoComplete="off" />
            <Field label="Bedrag" name="amount" inputMode="numeric" required autoComplete="off" hint={`Minimaal ${formatMoney(BOUNTY.min)}, contant.`} />
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" name="anonymous" className="mt-1 size-4 accent-lamp" />
              <span>Anoniem, 25% extra. Anderen kunnen je naam kopen voor 3x de premie.</span>
            </label>
            <div>
              <Submit name="do" value="bounty" disabled={!!o.jail}>
                Plaatsen
              </Submit>
            </div>
          </ActionForm>
        </Panel>
      </div>
    </>
  );
}
