import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { carArt } from "@/art";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { CAR_THEFT, TUNING, type TuningPart } from "@/config/balance";
import { carModel, repairPrice, sellPrice } from "@/game/cars";
import { bulletsForCar } from "@/game/family";
import { formatMoney, formatNumber } from "@/game/format";
import { carSpeed, tunePrice } from "@/game/race";
import { db } from "@/server/db";
import { membershipOf } from "@/server/family";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Garage" };

export default async function Garage() {
  const { player } = await requireSession();
  const [o, cars] = await Promise.all([
    getOverview(player.id),
    db.car.findMany({ where: { playerId: player.id }, orderBy: { createdAt: "desc" } }),
  ]);
  const crusher = (await membershipOf(player.id))?.family.crusher ?? 0;
  return (
    <>
      <PageTitle scene="garage" title="Garage">
        {cars.length} van {CAR_THEFT.garageSize} plaatsen bezet. Een auto blijft in het land waar je hem kreeg.
      </PageTitle>
      {cars.length === 0 ? (
        <Panel>
          <p className="text-mist">
            Je garage is leeg.{" "}
            <Link href="/auto-stelen" className="link">
              Steel een auto
            </Link>{" "}
            of koop er een in de{" "}
            <Link href="/winkel" className="link">
              showroom
            </Link>
            .
          </p>
        </Panel>
      ) : (
        <ActionForm action={playAction}>
          <input type="hidden" name="key" value={randomUUID()} />
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cars.map((car) => {
              const model = carModel(car.modelId)!;
              const off = !!o.jail || car.country !== o.player.country;
              return (
                <li key={car.id} className="paneel grid gap-3 p-3">
                  <Art svg={carArt(car.modelId)} className="h-24" />
                  <div>
                    <p className="font-semibold">{model.name}</p>
                    <p className="text-sm text-mist">
                      {car.damage}% schade · {car.country} · snelheid {carSpeed(car)}
                    </p>
                  </div>
                  <div className="grid gap-2">
                    <Submit name="do" value={`sellCar:${car.id}`} disabled={off}>
                      Verkopen {formatMoney(sellPrice(model.price, car.damage))}
                    </Submit>
                    {crusher > 0 && (
                      <Submit name="do" value={`crush:${car.id}`} quiet disabled={!!o.jail}>
                        Crushen, {formatNumber(bulletsForCar(model.price, car.damage))} kogels
                      </Submit>
                    )}
                    <div className="grid grid-cols-3 gap-1.5">
                      {(Object.keys(TUNING) as TuningPart[]).map((part) => (
                        <button
                          key={part}
                          type="submit"
                          name="do"
                          value={`tune:${car.id}/${part}`}
                          disabled={off || car[part] >= TUNING[part].max}
                          className="cursor-pointer rounded border border-lijn px-1 py-1.5 text-sm hover:border-mist disabled:cursor-not-allowed disabled:text-mist"
                        >
                          {TUNING[part].name} {car[part]}/{TUNING[part].max}
                          <span className="block text-mist">{car[part] >= TUNING[part].max ? "Vol" : formatMoney(tunePrice(model.price, part, car[part]))}</span>
                        </button>
                      ))}
                    </div>
                    {car.damage > 0 && (
                      <Submit name="do" value={`repairCar:${car.id}`} quiet disabled={off}>
                        Repareren {formatMoney(repairPrice(model.price, car.damage))}
                      </Submit>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </ActionForm>
      )}
    </>
  );
}
