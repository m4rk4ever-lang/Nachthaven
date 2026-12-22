import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { playAction } from "@/app/actions";
import { itemArt, spotArt } from "@/art";
import { Countdown } from "@/components/countdown";
import { ActionForm, Submit } from "@/components/forms";
import { LogPanel } from "@/components/log-panel";
import { Art, PageTitle, Panel, PlayerLink } from "@/components/ui";
import { MAP } from "@/config/balance";
import { buildingOf, spotChanceBp, spotIncome } from "@/game/estate";
import { formatChance, formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Plattegrond" };

export default async function CityMap({ searchParams }: { searchParams: Promise<{ spot?: string }> }) {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const country = o.player.country;
  const [spots, mine] = await Promise.all([
    db.spot.findMany({ where: { country, ownerId: { not: null } }, include: { owner: { select: { name: true, power: true } } } }),
    db.spot.findMany({ where: { ownerId: player.id }, orderBy: [{ country: "asc" }, { number: "asc" }] }),
  ]);
  const total = MAP.columns * MAP.rows;
  const asked = Number((await searchParams).spot);
  const number = Number.isInteger(asked) && asked >= 1 && asked <= total ? asked - 1 : (mine.find((s) => s.country === country)?.number ?? 0);
  const spot = spots.find((s) => s.number === number);
  const own = spot?.ownerId === player.id;
  const next = own ? MAP.buildings[spot.building + 1] : undefined;
  const ready = mine.reduce((n, s) => n + spotIncome(s.building, s.settledAt.getTime(), o.now).income, 0n);
  const perHour = mine.reduce((n, s) => n + buildingOf(s.building).income, 0n);
  const wait = o.readyAt("spotAttack");
  const safe = spot?.protectedUntil && spot.protectedUntil.getTime() > o.now ? spot.protectedUntil.getTime() : null;
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  return (
    <>
      <PageTitle scene="plattegrond" title="Plattegrond">
        Koop spots, zet er gebouwen op en haal de opbrengst op. Na {MAP.maxHours} uur stopt de teller, dus kom op tijd terug. Je kunt spots van anderen aanvallen.
      </PageTitle>
      <div className="grid gap-5">
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_320px]">
          <Panel title={country}>
            <ul className="grid gap-1" style={{ gridTemplateColumns: `repeat(${MAP.columns}, minmax(0, 1fr))` }}>
              {Array.from({ length: total }, (_, n) => {
                const s = spots.find((x) => x.number === n);
                const isMine = s?.ownerId === player.id;
                return (
                  <li key={n}>
                    <Link
                      href={`/plattegrond?spot=${n + 1}`}
                      scroll={false}
                      aria-current={n === number ? "true" : undefined}
                      aria-label={`Spot ${n + 1}, ${s ? `${buildingOf(s.building).name} van ${isMine ? "jou" : s.owner?.name}` : "te koop"}`}
                      className={`grid aspect-square place-items-center overflow-hidden rounded-sm border text-xs hover:border-mist ${isMine ? "border-lamp bg-staal" : s ? "border-lijn bg-staal" : "border-dashed border-lijn bg-water text-mist"} ${n === number ? "outline-2 outline-tekst" : ""}`}
                    >
                      {s ? <Art svg={spotArt(buildingOf(s.building).id)} className="w-full" /> : n + 1}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-sm text-mist">Oranje rand is van jou. Een nummer is te koop.</p>
          </Panel>
          <Panel title={`Spot ${number + 1}`}>
            <ActionForm action={playAction}>
              {key}
              <Art svg={itemArt(buildingOf(spot?.building ?? 0).id)} className="h-28" />
              {!spot ? (
                <>
                  <p>Deze grond is van niemand. Na aankoop is je spot {MAP.protectionHours} uur beschermd.</p>
                  <Submit name="do" value={`spotBuy:${number}`} disabled={!!o.jail || o.cash < MAP.price || mine.length >= MAP.maxSpots}>
                    Kopen voor {formatMoney(MAP.price)}
                  </Submit>
                </>
              ) : own ? (
                <>
                  <p>
                    {buildingOf(spot.building).name}, {formatMoney(buildingOf(spot.building).income)} per uur.
                  </p>
                  {next ? (
                    <>
                      <p className="text-mist">
                        {next.name} levert {formatMoney(next.income)} per uur op.
                      </p>
                      <Submit name="do" value={`spotBuild:${number}`} disabled={!!o.jail || o.cash < next.price}>
                        Bouwen voor {formatMoney(next.price)}
                      </Submit>
                    </>
                  ) : (
                    <p className="text-mist">Dit is het hoogste gebouw.</p>
                  )}
                </>
              ) : (
                <>
                  <p>
                    {buildingOf(spot.building).name} van <PlayerLink name={spot.owner!.name} />, {formatMoney(buildingOf(spot.building).income)} per uur.
                  </p>
                  {safe ? (
                    <p className="text-mist">
                      Beschermd, nog <Countdown now={o.now} until={safe} />
                    </p>
                  ) : (
                    <>
                      <p className="text-mist">
                        Kans {formatChance(spotChanceBp(o.player.power, spot.owner!.power))}. Kost {MAP.attackBullets} kogels. Het gebouw verliest een niveau.
                      </p>
                      {wait && (
                        <p className="text-mist">
                          Aanvallen kan over <Countdown now={o.now} until={wait} />
                        </p>
                      )}
                      <Submit name="do" value={`spotAttack:${number}`} disabled={!!o.jail || !!wait || o.player.bullets < MAP.attackBullets || mine.length >= MAP.maxSpots}>
                        Aanvallen
                      </Submit>
                    </>
                  )}
                </>
              )}
            </ActionForm>
          </Panel>
        </div>
        <Panel title={`Jouw spots, ${mine.length} van ${MAP.maxSpots}`}>
          {mine.length === 0 ? (
            <p className="text-mist">Je hebt nog geen spots.</p>
          ) : (
            <ActionForm action={playAction}>
              {key}
              <p>
                {formatMoney(perHour)} per uur. Er staat <b>{formatMoney(ready)}</b> klaar.
              </p>
              <p className="text-sm text-mist">{mine.map((s) => `${s.country} ${s.number + 1}: ${buildingOf(s.building).name.toLowerCase()}`).join(" · ")}</p>
              <Submit name="do" value="spotCollect" disabled={!!o.jail || ready === 0n}>
                Ophalen
              </Submit>
              <p className="text-sm text-mist">Met meer dan 5 spots duurt je bescherming tegen Attack 45 minuten in plaats van 30. Je hebt {formatNumber(o.player.bullets)} kogels.</p>
            </ActionForm>
          )}
        </Panel>
        <LogPanel kinds={["SPOT"]} title="Nieuws van de straat" />
      </div>
    </>
  );
}
