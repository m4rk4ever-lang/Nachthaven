import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { itemArt } from "@/art";
import { Countdown } from "@/components/countdown";
import { ActionForm, Field, Submit } from "@/components/forms";
import { Art, PageTitle, Panel } from "@/components/ui";
import { GUARDS, HOMES, PROTECTION } from "@/config/balance";
import { healPrice, homeOf, protectionSeconds } from "@/game/combat";
import { formatDuration, formatMoney } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Veiligheid" };

export default async function Safety() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const p = o.player;
  const heir = p.heirId ? await db.player.findUnique({ where: { id: p.heirId }, select: { name: true } }) : null;
  const time = (d: Date | null) => (d && d.getTime() > o.now ? d.getTime() : 0);
  const [newcomer, protectedUntil, hidden] = [time(p.newcomerUntil), time(p.protectedUntil), time(p.hiddenUntil)];
  const hideWait = o.readyAt("hide") ?? 0;
  const off = !!o.jail;
  const clock = (until: number) => <Countdown key={until} until={until} now={o.now} done="voorbij" />;
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  const home = homeOf(p.home);
  return (
    <>
      <PageTitle scene="veiligheid" title="Veiligheid">
        {newcomer ? <>Als nieuwkomer ben je nog {clock(newcomer)} beschermd. Dat vervalt zodra je zelf aanvalt.</> : "Bescherm jezelf tegen Attack en moord."}
      </PageTitle>
      <div className="grid gap-5">
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Panel title="Ziekenhuis">
            <ActionForm action={playAction}>
              {key}
              <p>
                Je gezondheid is <strong>{p.health}%</strong>.
              </p>
              <Submit name="do" value="heal" disabled={off || p.health === 100}>
                {p.health === 100 ? "Je bent gezond" : `Genezen voor ${formatMoney(healPrice(p.health))}`}
              </Submit>
            </ActionForm>
          </Panel>
          <Panel title="Bescherming tegen Attack">
            <ActionForm action={playAction}>
              {key}
              <p>{protectedUntil ? <>Nog {clock(protectedUntil)} beschermd.</> : `Duurt ${formatDuration(protectionSeconds(0))}. Stopt geen moord.`}</p>
              <Submit name="do" value="protect" disabled={off || !!protectedUntil}>
                Kopen voor {formatMoney(PROTECTION.price)}
              </Submit>
            </ActionForm>
          </Panel>
          <Panel title="Onderduiken">
            <ActionForm action={playAction}>
              {key}
              {hidden ? (
                <>
                  <p>Je bent nog {clock(hidden)} ondergedoken. Je kunt zelf niet aanvallen, schieten of reizen.</p>
                  <Submit name="do" value="comeOut" quiet>
                    Tevoorschijn komen
                  </Submit>
                </>
              ) : (
                <>
                  <p>Niemand kan je aanvallen of neerschieten. Je kunt zelf ook niet aanvallen, schieten of reizen.</p>
                  {hideWait > 0 && <p className="text-mist">Weer mogelijk over {clock(hideWait)}</p>}
                  <div className="flex flex-wrap gap-2">
                    {PROTECTION.hideHours.map((h) => (
                      <Submit key={h} name="do" value={`hide:${h}`} quiet disabled={off || hideWait > 0}>
                        {h} uur, {formatMoney(PROTECTION.hidePricePerHour * BigInt(h))}
                      </Submit>
                    ))}
                  </div>
                </>
              )}
            </ActionForm>
          </Panel>
          <Panel title="Testament">
            <ActionForm action={playAction}>
              {key}
              <Field key={heir?.name} label="Begunstigde" name="name" autoComplete="off" defaultValue={heir?.name} hint="Krijgt 15% van je bankgeld als je doodgaat. Leeg = niemand." />
              <Submit name="do" value="heir">
                Opslaan
              </Submit>
            </ActionForm>
          </Panel>
        </div>
        <ActionForm action={playAction} className="grid gap-5">
          {key}
          <Panel title="Woning en lijfwachten">
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {HOMES.filter((h) => h.price > 0n).map((h) => (
                <li key={h.id} className="grid content-between gap-3 rounded border border-lijn bg-water p-3">
                  <Art svg={itemArt(h.id)} className="h-24" />
                  <div>
                    <p className="font-semibold">{h.name}</p>
                    <p className="text-sm text-mist">{(h.factorBp / 10_000).toLocaleString("nl-NL")}x zoveel kogels nodig</p>
                  </div>
                  <Submit name="do" value={`home:${h.id}`} quiet disabled={off || h.factorBp <= home.factorBp || o.cash < h.price}>
                    {h.id === p.home ? "Je woont hier" : formatMoney(h.price)}
                  </Submit>
                </li>
              ))}
              <li className="grid content-between gap-3 rounded border border-lijn bg-water p-3">
                <Art svg={itemArt("lijfwacht")} className="h-24" />
                <div>
                  <p className="font-semibold">Lijfwacht</p>
                  <p className="text-sm text-mist">
                    Je hebt er {p.guards} van {GUARDS.max}. Elk +{GUARDS.factorBp / 100}% kogels nodig.
                  </p>
                </div>
                <Submit name="do" value="guard" quiet disabled={off || p.guards >= GUARDS.max || o.cash < GUARDS.price}>
                  {formatMoney(GUARDS.price)}
                </Submit>
              </li>
            </ul>
          </Panel>
        </ActionForm>
      </div>
    </>
  );
}
