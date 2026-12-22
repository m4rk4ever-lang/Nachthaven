import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { Countdown } from "@/components/countdown";
import { ActionForm, Field, Submit } from "@/components/forms";
import { LogPanel } from "@/components/log-panel";
import { PageTitle, Panel } from "@/components/ui";
import { LOTTERY } from "@/config/balance";
import { formatDateTime, formatMoney, formatNumber } from "@/game/format";
import { nextDraw } from "@/server/casino";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Loterij" };

export default async function Lottery() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const roundAt = nextDraw(new Date(o.now));
  const [all, mine] = await Promise.all([
    db.lotteryTicket.aggregate({ where: { roundAt }, _sum: { count: true } }),
    db.lotteryTicket.findUnique({ where: { roundAt_playerId: { roundAt, playerId: player.id } } }),
  ]);
  const sold = all._sum.count ?? 0;
  return (
    <>
      <PageTitle scene="loterij" title="Loterij">
        Elke dag één winnaar. Die krijgt 90% van de pot op de bank.
      </PageTitle>
      <div className="grid gap-5">
        <Panel>
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                ["Hoofdprijs nu", formatMoney((LOTTERY.ticketPrice * BigInt(sold) * BigInt(LOTTERY.prizeBp)) / 10_000n)],
                ["Verkocht", `${formatNumber(sold)} loten`],
                ["Jouw loten", formatNumber(mine?.count ?? 0)],
                ["Trekking", formatDateTime(roundAt)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-sm text-mist">{k}</dt>
                  <dd className="font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-mist">
              Nog <Countdown key={roundAt.getTime()} until={roundAt.getTime()} now={o.now} />
            </p>
            <Field label="Aantal loten" name="amount" inputMode="numeric" defaultValue="1" required hint={`${formatMoney(LOTTERY.ticketPrice)} per lot, maximaal ${formatNumber(LOTTERY.maxTickets)} per trekking.`} />
            <div>
              <Submit name="do" value="tickets">Kopen</Submit>
            </div>
          </ActionForm>
        </Panel>
        <LogPanel kinds={["LOTERIJ"]} title="Eerdere winnaars" />
      </div>
    </>
  );
}
