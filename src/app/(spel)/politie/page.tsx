import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { POLICE } from "@/config/balance";
import { policeChanceBp } from "@/game/combat";
import { formatChance, formatMoney, formatNumber } from "@/game/format";
import { policeRoundAt } from "@/server/combat";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Politie" };

export default async function Police() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const roundAt = policeRoundAt(new Date(o.now));
  const round = await db.policeRound.findUnique({ where: { roundAt_country: { roundAt, country: o.player.country } } });
  const left = POLICE.agents - (round?.killed ?? 0);
  const next = roundAt.getTime() + POLICE.roundSeconds * 1_000;
  return (
    <>
      <PageTitle scene="politie" title="Politie">
        Elke 15 minuten komen er {POLICE.agents} nieuwe agenten per land. Mis je, dan verlies je gezondheid.
      </PageTitle>
      <Panel>
        <ActionForm action={playAction}>
          <input type="hidden" name="key" value={randomUUID()} />
          <div className="flex flex-wrap items-center gap-4">
            <div className="min-w-48 flex-1">
              <p className="font-semibold">
                Nog {left} {left === 1 ? "agent" : "agenten"} in {o.player.country}
              </p>
              <p className="text-sm text-mist">
                Nieuwe over <Countdown key={next} until={next} now={o.now} />. Kost {POLICE.bullets} kogels, je hebt er {formatNumber(o.player.bullets)}.
                Levert {formatMoney(POLICE.reward.min)} tot {formatMoney(POLICE.reward.max)} op.
              </p>
            </div>
            <p className="text-lg font-semibold">{formatChance(policeChanceBp(o.player.murderBp))}</p>
            <Submit name="do" value="police" disabled={left < 1 || !!o.jail || o.player.bullets < POLICE.bullets || o.player.health < POLICE.minHealth}>
              Schieten
            </Submit>
          </div>
        </ActionForm>
      </Panel>
      {o.player.health < POLICE.minHealth && (
        <p className="mt-4 text-slecht">
          Je bent te zwaar gewond.{" "}
          <Link href="/veiligheid" className="link">
            Naar het ziekenhuis
          </Link>
        </p>
      )}
    </>
  );
}
