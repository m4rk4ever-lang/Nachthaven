import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { itemArt } from "@/art";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { COUNTRIES } from "@/config/balance";
import { formatDuration } from "@/game/format";
import { bestPlane, travelSeconds } from "@/game/trade";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Reizen" };

export default async function Travel() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const plane = bestPlane(o.owned);
  const wait = Math.max(o.readyAt("travel") ?? 0, o.jail?.until ?? 0);
  return (
    <>
      <PageTitle scene="reizen" title="Reizen">
        Je bent in {o.player.country}. Je komt direct aan en wacht daarna {formatDuration(travelSeconds(o.owned))} tot je volgende reis.
      </PageTitle>
      <ActionForm action={playAction} className="grid gap-5">
        <input type="hidden" name="key" value={randomUUID()} />
        <Panel>
          <div className="flex flex-wrap items-center gap-4">
            {plane && <Art svg={itemArt(plane.id)} className="h-16 w-36 rounded bg-water" />}
            <p className="flex-1">
              {plane ? plane.name : "Je hebt nog geen vliegtuig."}{" "}
              <Link href="/winkel" className="link">
                Bekijk vliegtuigen
              </Link>
            </p>
            {wait > 0 && (
              <p className="text-mist">
                Weer op reis over <Countdown key={wait} until={wait} now={o.now} done="een moment" />
              </p>
            )}
          </div>
        </Panel>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {COUNTRIES.map((c) => (
            <li key={c} className="grid">
              <Submit name="do" value={`travel:${c}`} quiet disabled={wait > 0 || c === o.player.country}>
                {c}
              </Submit>
            </li>
          ))}
        </ul>
      </ActionForm>
    </>
  );
}
