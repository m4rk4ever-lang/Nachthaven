import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { LogPanel } from "@/components/log-panel";
import { PageTitle, PlayerLink } from "@/components/ui";
import { CASINO, type CasinoGame } from "@/config/balance";
import { formatMoney } from "@/game/format";
import { visibleHand } from "@/server/casino";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Casino" };

export default async function Casino() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const [objects, hand] = await Promise.all([db.casinoObject.findMany({ where: { country: o.player.country }, include: { owner: { select: { name: true } } } }), visibleHand(player.id)]);
  return (
    <>
      <PageTitle scene="casino" title={`Casino in ${o.player.country}`}>
        Je speelt met contant spelgeld. Het huis heeft altijd een klein voordeel. Ook open als je in de gevangenis zit.
      </PageTitle>
      <div className="grid gap-5">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(CASINO.games) as CasinoGame[]).map((id) => {
            const object = objects.find((x) => x.game === id);
            return (
              <li key={id} className="paneel grid content-between gap-3 p-4">
                <div>
                  <p className="text-lg font-semibold">{CASINO.games[id].name}</p>
                  <p className="text-sm text-mist">Maximaal {formatMoney(object?.ownerId ? object.maxBet : CASINO.houseMaxBet)}</p>
                  <p className="text-sm text-mist">{object?.owner ? <>Van <PlayerLink name={object.owner.name} /></> : "Van het huis"}</p>
                </div>
                <Link href={`/casino/${id}`} className="knop">
                  {hand?.game === id ? "Hand afmaken" : "Spelen"}
                </Link>
              </li>
            );
          })}
        </ul>
        <LogPanel kinds={["CASINO", "POKER"]} />
      </div>
    </>
  );
}
