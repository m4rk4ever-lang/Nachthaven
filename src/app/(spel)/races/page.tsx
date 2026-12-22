import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { carArt } from "@/art";
import { ActionForm, Field, Submit } from "@/components/forms";
import { LogPanel } from "@/components/log-panel";
import { Art, PageTitle, Panel, PlayerLink } from "@/components/ui";
import { RACE } from "@/config/balance";
import { carModel } from "@/game/cars";
import { formatMoney } from "@/game/format";
import { carSpeed } from "@/game/race";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Races" };

export default async function Races() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const [cars, open] = await Promise.all([
    db.car.findMany({ where: { playerId: player.id, country: o.player.country } }),
    db.challenge.findMany({ where: { kind: "RACE" }, include: { creator: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const theirs = await db.car.findMany({ where: { id: { in: open.flatMap((c) => (c.carId ? [c.carId] : [])) } } });
  const sorted = [...cars].sort((a, b) => carSpeed(b) - carSpeed(a));
  const select = (
    <label className="grid gap-1.5 font-medium">
      Jouw auto
      <select name="carId" className="veld">
        {sorted.map((c) => (
          <option key={c.id} value={c.id}>
            {carModel(c.modelId)?.name}, snelheid {carSpeed(c)}, {c.damage}% schade
          </option>
        ))}
      </select>
    </label>
  );
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  const none = cars.length === 0;
  return (
    <>
      <PageTitle scene="races" title="Races">
        Tunen doe je in de{" "}
        <Link href="/garage" className="link">
          garage
        </Link>
        . Elke race kost je auto een beetje schade. Met vier tot zes spelers race je op het{" "}
        <Link href="/groepsmisdaad?soort=CIRCUIT" className="link">
          circuit
        </Link>
        .
      </PageTitle>
      {none && <p className="mb-5 text-slecht">Je hebt geen auto in {o.player.country}.</p>}
      <div className="grid gap-5">
        <Panel title="Open uitdagingen">
          {open.length === 0 ? (
            <p className="text-mist">Er staat nu niets open.</p>
          ) : (
            <ActionForm action={playAction}>
              {key}
              {!none && select}
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {open.map((c) => {
                  const car = theirs.find((x) => x.id === c.carId);
                  if (!car) return null;
                  return (
                    <li key={c.id} className="grid gap-3 rounded border border-lijn bg-water p-3">
                      <Art svg={carArt(car.modelId)} className="h-20" />
                      <p>
                        {c.creatorId === player.id ? "Jij" : <PlayerLink name={c.creator.name} />}
                        <span className="block text-sm text-mist">
                          {carModel(car.modelId)?.name}, snelheid {carSpeed(car)}
                        </span>
                        <span className="block font-semibold">{c.forCar ? "Om de auto" : `Om ${formatMoney(c.stake)}`}</span>
                      </p>
                      {c.creatorId === player.id ? (
                        <Submit name="do" value={`withdraw:${c.id}`} quiet>Intrekken</Submit>
                      ) : (
                        <Submit name="do" value={`accept:${c.id}`} disabled={none || o.cash < c.stake}>Racen</Submit>
                      )}
                    </li>
                  );
                })}
              </ul>
            </ActionForm>
          )}
        </Panel>
        {!none && (
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Panel title="Straatrace, 50% kans">
              <ActionForm action={playAction}>
                {key}
                {select}
                <Field label="Inzet" name="amount" inputMode="numeric" defaultValue="1000" required hint={`${formatMoney(RACE.minStake)} tot ${formatMoney(RACE.maxStake)}. Dubbel of niets.`} />
                <Submit name="do" value="street" disabled={!!o.jail}>Racen</Submit>
              </ActionForm>
            </Panel>
            <Panel title="Speler uitdagen">
              <ActionForm action={playAction}>
                {key}
                {select}
                <Field label="Inzet" name="amount" inputMode="numeric" defaultValue="1000" />
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" name="forCar" className="mt-1 size-4 accent-lamp" />
                  <span>Race om de auto in plaats van geld. De winnaar krijgt de auto van de verliezer.</span>
                </label>
                <Submit name="do" value="raceOpen">Uitdaging openen</Submit>
              </ActionForm>
            </Panel>
          </div>
        )}
        <LogPanel kinds={["RACE"]} />
      </div>
    </>
  );
}
