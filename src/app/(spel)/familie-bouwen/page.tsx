import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { itemArt } from "@/art";
import { ActionForm, Submit } from "@/components/forms";
import { NoFamily } from "@/components/no-family";
import { Art, PageTitle, Panel } from "@/components/ui";
import { BUILDINGS, FAMILY, type BuildingId } from "@/config/balance";
import { energyPerHour, may } from "@/game/family";
import { formatMoney, formatNumber } from "@/game/format";
import { membershipOf } from "@/server/family";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Bouwen" };

export default async function Build() {
  const { player } = await requireSession();
  const mine = await membershipOf(player.id);
  if (!mine) return <NoFamily />;
  const { family, role } = mine;
  const allowed = may(role, "build");
  const use = energyPerHour(family);
  const items = [
    ...Object.entries(BUILDINGS).map(([id, b]) => ({ id, ...b, have: family[id as BuildingId] })),
    { id: "energy", name: "Energie", price: FAMILY.energyPrice, max: FAMILY.maxEnergy, text: `Verbruik nu ${use} per uur`, have: family.energy },
  ];
  return (
    <>
      <PageTitle scene="bouwen" title="Bouwen">
        Op de familiebank staat {formatMoney(family.account!.balance)}. De energie is genoeg voor {formatNumber(Math.floor(family.energy / use))} uur. Daarna
        stoppen inkomsten en uurloon.
      </PageTitle>
      <ActionForm action={playAction}>
        <input type="hidden" name="key" value={randomUUID()} />
        <Panel>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((b) => (
              <li key={b.id} className="grid content-between gap-3 rounded border border-lijn bg-water p-3">
                <Art svg={itemArt(b.id)} className="h-24" />
                <div>
                  <p className="font-semibold">
                    {b.name} <span className="font-normal text-mist">{formatNumber(b.have)} van {formatNumber(b.max)}</span>
                  </p>
                  <p className="text-sm text-mist">{b.text}</p>
                </div>
                {allowed && (
                  <div className="flex gap-2">
                    <input name={`amount-${b.id}`} aria-label={`Aantal ${b.name}`} inputMode="numeric" defaultValue={b.id === "energy" ? 100 : 1} className="veld !w-20" />
                    <Submit name="do" value={`familyBuild:${b.id}`} disabled={b.have >= b.max || family.account!.balance < b.price} aria-label={`Kopen: ${b.name}`}>
                      {formatMoney(b.price)}
                    </Submit>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </ActionForm>
      {!allowed && <p className="mt-4 text-mist">Alleen owner, leader en manager kunnen bouwen.</p>}
    </>
  );
}
