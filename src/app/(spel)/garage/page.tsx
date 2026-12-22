import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { carArt } from "@/art";
import { ActionForm, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { CAR_THEFT } from "@/config/balance";
import { carModel, repairPrice, sellPrice } from "@/game/cars";
import { formatMoney } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Garage" };

export default async function Garage() {
  const { player } = await requireSession();
  const [o, cars] = await Promise.all([
    getOverview(player.id),
    db.car.findMany({ where: { playerId: player.id }, orderBy: { createdAt: "desc" } }),
  ]);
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
                      {car.damage}% schade · {car.country}
                    </p>
                  </div>
                  <div className="grid gap-2">
                    <Submit name="do" value={`sellCar:${car.id}`} disabled={off}>
                      Verkopen {formatMoney(sellPrice(model.price, car.damage))}
                    </Submit>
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
