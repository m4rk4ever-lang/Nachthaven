import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { ActionForm, Submit } from "@/components/forms";
import { LogPanel } from "@/components/log-panel";
import { PageTitle, Panel, PlayerLink } from "@/components/ui";
import { ARM_CLASSES } from "@/config/balance";
import { formatMoney } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Handjedruk" };

export default async function ArmWrestling() {
  const { player } = await requireSession();
  const [o, open] = await Promise.all([
    getOverview(player.id),
    db.challenge.findMany({ where: { kind: "ARM" }, include: { creator: { select: { name: true } } }, orderBy: { stake: "asc" }, take: 50 }),
  ]);
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  return (
    <>
      <PageTitle scene="handjedruk" title="Handjedruk">
        Eerlijk 50/50. De winnaar krijgt beide inzetten. Er zijn acht klassen.
      </PageTitle>
      <div className="grid gap-5">
        <Panel title="Open uitdagingen" flush>
          {open.length === 0 ? (
            <p className="p-4 text-mist">Er staat nu niets open.</p>
          ) : (
            <ActionForm action={playAction}>
              {key}
              <table className="tabel">
                <tbody>
                  {open.map((c) => (
                    <tr key={c.id}>
                      <td>{c.creatorId === player.id ? "Jij" : <PlayerLink name={c.creator.name} />}</td>
                      <td>Klasse {ARM_CLASSES.findIndex((s) => s === c.stake) + 1}</td>
                      <td className="text-right">{formatMoney(c.stake)}</td>
                      <td className="text-right">
                        {c.creatorId === player.id ? (
                          <Submit name="do" value={`withdraw:${c.id}`} quiet>Intrekken</Submit>
                        ) : (
                          <Submit name="do" value={`accept:${c.id}`} disabled={o.cash < c.stake}>Aannemen</Submit>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ActionForm>
          )}
        </Panel>
        <Panel title="Zelf uitdagen">
          <ActionForm action={playAction}>
            {key}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {ARM_CLASSES.map((stake, i) => (
                <Submit key={i} name="do" value={`armOpen:${i}`} quiet disabled={o.cash < stake}>
                  {i + 1}: {formatMoney(stake)}
                </Submit>
              ))}
            </div>
          </ActionForm>
        </Panel>
        <LogPanel kinds={["HANDJEDRUK"]} />
      </div>
    </>
  );
}
