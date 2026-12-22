import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { itemArt } from "@/art";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { bestTool, theftChanceBp } from "@/game/cars";
import { formatChance, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Auto stelen" };

export default async function StealCar() {
  const { player } = await requireSession();
  const [o, found] = await Promise.all([
    getOverview(player.id),
    db.crimeStat.findUnique({ where: { playerId_crimeId: { playerId: player.id, crimeId: "auto" } } }),
  ]);
  const stat = found ?? { attempts: 0, successes: 0 };
  const tool = bestTool(o.owned);
  const wait = Math.max(o.readyAt("stealCar") ?? 0, o.jail?.until ?? 0);
  return (
    <>
      <PageTitle scene="autos" title="Auto stelen">
        Een gestolen auto komt met schade in je garage. Daar kun je hem repareren of verkopen.
      </PageTitle>
      <Panel>
        <ActionForm action={playAction}>
          <input type="hidden" name="key" value={randomUUID()} />
          {tool ? (
            <div className="flex flex-wrap items-center gap-4">
              <Art svg={itemArt(tool.id)} className="h-16 w-32 rounded bg-water" />
              <div className="min-w-40 flex-1">
                <p className="font-semibold">{tool.name}</p>
                <p className="text-sm text-mist">
                  Je hebt er {formatNumber(o.owned(tool.id))}. {formatNumber(stat.successes)} van {formatNumber(stat.attempts)} pogingen gelukt.
                </p>
              </div>
              <p className="text-lg font-semibold">{formatChance(theftChanceBp(stat, tool.bonusBp))}</p>
              <Submit name="do" value="steal" disabled={wait > 0}>
                Auto stelen
              </Submit>
            </div>
          ) : (
            <p>
              Je hebt gereedschap nodig. Koop een schroevendraaier in de{" "}
              <Link href="/winkel" className="link">
                winkel
              </Link>
              .
            </p>
          )}
          {wait > 0 && (
            <p className="text-mist">
              Volgende poging over <Countdown key={wait} until={wait} now={o.now} done="een moment" />
            </p>
          )}
        </ActionForm>
      </Panel>
    </>
  );
}
