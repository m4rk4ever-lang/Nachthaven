import type { Metadata } from "next";
import { PageTitle, Panel } from "@/components/ui";
import { RANKS, REFERRAL } from "@/config/balance";
import { formatDate, formatMoney } from "@/game/format";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Uitnodigen" };

export default async function Invite() {
  const { player } = await requireSession();
  const referrals = await db.referral.findMany({
    where: { referrerId: player.id },
    include: { referred: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return (
    <>
      <PageTitle title="Uitnodigen">
        Je krijgt {formatMoney(REFERRAL.reward)} op je bank zodra iemand via jouw link {RANKS[REFERRAL.minRankIndex]!.name} is en
        zijn e-mailadres heeft bevestigd.
      </PageTitle>
      <div className="grid gap-5">
        <Panel title="Jouw link">
          <input readOnly aria-label="Jouw link" className="veld" value={`${env.appUrl}/registreren?via=${player.name}`} />
        </Panel>
        <Panel title="Aangebrachte spelers" flush>
          {referrals.length === 0 ? (
            <p className="p-4 text-mist">Nog niemand.</p>
          ) : (
            <table className="tabel">
              <tbody>
                {referrals.map((r) => (
                  <tr key={r.referredId}>
                    <td>{r.referred.name}</td>
                    <td className="text-mist">{formatDate(r.createdAt)}</td>
                    <td className="text-right">{r.rewardedAt ? "Uitbetaald" : "Nog niet uitbetaald"}</td>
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
