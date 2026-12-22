import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { Countdown } from "@/components/countdown";
import { ActionForm, Field, Submit } from "@/components/forms";
import { LogPanel } from "@/components/log-panel";
import { PageTitle, Panel, PlayerLink } from "@/components/ui";
import { DUNGEON, HIGHWAY, LOBBIES, LOBBY_ROLE_NAMES, ORGANIZED, type LobbyKindId, type LobbyRole } from "@/config/balance";
import { carModel } from "@/game/cars";
import { formatMoney, formatNumber } from "@/game/format";
import { carSpeed } from "@/game/race";
import { db } from "@/server/db";
import { freeRoles, isLobbyKind } from "@/server/lobby";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Samen" };

const TEXT: Record<LobbyKindId, string> = {
  HIGHWAY: `Twee spelers. De leider betaalt ${formatMoney(HIGHWAY.weaponPrice)} voor wapens en legt kogels in, de bestuurder rijdt.`,
  ORGANIZED: "Vier spelers. De leider betaalt $25.000 en verdeelt de buit. De wapenexpert, codekraker en bestuurder leveren hun deel.",
  DUNGEON: `Vijf spelers met wapens en kogels tegen ${DUNGEON.bosses.length} bazen op rij. Meer kogels en power betekent verder komen.`,
  BATTLE: "Twee tegen twee om geld. Het team met de meeste power heeft de beste kans. Speler 1 en 3 zijn samen.",
  CIRCUIT: "Vier tot zes racers. De snelste auto heeft de beste kans. Prijzen: 60%, 30% en 10% van de pot.",
};

export default async function Together({ searchParams }: { searchParams: Promise<{ soort?: string }> }) {
  const { player } = await requireSession();
  const { soort = "" } = await searchParams;
  const o = await getOverview(player.id);
  const mine = await db.lobbyMember.findUnique({ where: { playerId: player.id }, include: { lobby: { include: { members: { include: { player: { select: { name: true } } }, orderBy: { joinedAt: "asc" } } } } } });
  const kind: LobbyKindId = mine?.lobby.kind ?? (isLobbyKind(soort) ? soort : "ORGANIZED");
  const rules = LOBBIES[kind];
  const [lobbies, cars] = await Promise.all([
    db.lobby.findMany({ where: { kind, doneAt: null, OR: [{ inviteOnly: false }, { invited: { has: player.id } }] }, include: { members: { include: { player: { select: { name: true } } } } }, orderBy: { createdAt: "desc" }, take: 30 }),
    db.car.findMany({ where: { playerId: player.id, country: o.player.country }, orderBy: { createdAt: "desc" } }),
  ]);
  const wait = Math.max(rules.cooldown ? (o.readyAt(rules.cooldown) ?? 0) : 0, o.jail?.until ?? 0);
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  const betting = kind === "BATTLE" || kind === "CIRCUIT";
  const carField = (
    <label className="grid gap-1.5 font-medium">
      Auto
      <select name="carId" className="veld" required>
        {cars.map((c) => (
          <option key={c.id} value={c.id}>
            {carModel(c.modelId)?.name}, {c.damage}% schade, snelheid {carSpeed(c)}
          </option>
        ))}
      </select>
      {cars.length === 0 && <span className="text-sm text-slecht">Je hebt geen auto in {o.player.country}.</span>}
    </label>
  );

  const contribution = (role: LobbyRole) => {
    if (kind === "ORGANIZED" && role === "WEAPONS")
      return (
        <>
          <label className="grid gap-1.5 font-medium">
            Geweren
            <select name="rifles" className="veld">
              <option value="1">1 geweer, $25.000</option>
              <option value="2">2 geweren, $50.000</option>
            </select>
          </label>
          <Field label="Kogels" name="bullets" inputMode="numeric" defaultValue="100" required hint={`1 tot 200. Je hebt er ${formatNumber(o.player.bullets)}.`} />
        </>
      );
    if (kind === "ORGANIZED" && role === "CODE")
      return (
        <label className="grid gap-1.5 font-medium">
          Apparaat
          <select name="tool" className="veld">
            <option value="machine">Decodeermachine, $40.000, meer kans en buit</option>
            <option value="watch">Horloge, $20.000</option>
          </select>
        </label>
      );
    if (kind === "HIGHWAY" && role === "LEADER") return <Field label="Kogels" name="bullets" inputMode="numeric" defaultValue="50" required hint={`1 tot ${HIGHWAY.bullets.max}. Je hebt er ${formatNumber(o.player.bullets)}.`} />;
    if (kind === "DUNGEON") return <Field label="Kogels" name="bullets" inputMode="numeric" defaultValue="50" required hint={`${DUNGEON.bullets.min} tot ${formatNumber(DUNGEON.bullets.max)}. Je hebt er ${formatNumber(o.player.bullets)}. Je hebt ook een wapen nodig.`} />;
    if (role === "DRIVER" || kind === "CIRCUIT") return carField;
    return <p className="text-mist">{kind === "ORGANIZED" ? "Jij betaalt $25.000 bij de start." : "Je hoeft niets in te leggen behalve je inzet."}</p>;
  };

  return (
    <>
      <PageTitle scene={kind === "DUNGEON" ? "dungeon" : kind === "CIRCUIT" ? "races" : "samen"} title={rules.name}>
        {TEXT[kind]}
      </PageTitle>
      <div className="grid gap-5">
        {!mine && (
          <nav aria-label="Soort" className="flex flex-wrap gap-2">
            {(Object.keys(LOBBIES) as LobbyKindId[]).map((k) => (
              <Link key={k} href={`/groepsmisdaad?soort=${k}`} aria-current={k === kind ? "page" : undefined} className="knop-stil aria-[current=page]:border-lamp aria-[current=page]:text-lamp">
                {LOBBIES[k].name}
              </Link>
            ))}
          </nav>
        )}
        {wait > 0 && (
          <p className="text-mist">
            Je kunt weer meedoen over <Countdown key={wait} until={wait} now={o.now} done="een moment" />
          </p>
        )}
        {mine ? (
          <>
            <Panel title={`Jouw lobby in ${mine.lobby.country}`} flush>
              <table className="tabel">
                <tbody>
                  {mine.lobby.members.map((m) => (
                    <tr key={m.playerId}>
                      <td>{LOBBY_ROLE_NAMES[m.role as LobbyRole]}</td>
                      <td>
                        <PlayerLink name={m.player.name} />
                      </td>
                      <td className={m.ready ? "text-goed" : "text-mist"}>{m.ready ? "Gereed" : "Nog niet gereed"}</td>
                    </tr>
                  ))}
                  {freeRoles(mine.lobby).map((r, i) => (
                    <tr key={i} className="text-mist">
                      <td>{LOBBY_ROLE_NAMES[r]}</td>
                      <td colSpan={2}>Vrij. Een computerspeler sluit aan zodra er een kan en het kan betalen.</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Panel title={mine.ready ? "Bijdrage aanpassen" : "Jouw bijdrage"}>
                <ActionForm action={playAction}>
                  {key}
                  {betting && <p>Inzet: {formatMoney(mine.lobby.stake)} per speler.</p>}
                  {contribution(mine.role as LobbyRole)}
                  <Submit name="do" value="lobbyReady" quiet={mine.ready}>
                    {mine.ready ? "Opslaan" : "Gereed"}
                  </Submit>
                </ActionForm>
              </Panel>
              {mine.role === "LEADER" && (
                <Panel title="Starten">
                  <ActionForm action={playAction}>
                    {key}
                    {(kind === "ORGANIZED" || kind === "HIGHWAY") && (
                      <fieldset className="grid grid-cols-2 gap-3">
                        <legend className="mb-2 font-medium">Verdeling in procenten, samen 100</legend>
                        {Object.entries(kind === "ORGANIZED" ? ORGANIZED.shares : HIGHWAY.shares).map(([role, percent]) => (
                          <label key={role} className="grid gap-1 text-sm">
                            {LOBBY_ROLE_NAMES[role as LobbyRole]}
                            <input name="share" inputMode="numeric" defaultValue={percent} className="veld" />
                          </label>
                        ))}
                      </fieldset>
                    )}
                    <Submit name="do" value="lobbyStart" disabled={mine.lobby.members.length < rules.min || mine.lobby.members.some((m) => !m.ready)}>
                      Starten
                    </Submit>
                  </ActionForm>
                </Panel>
              )}
              {mine.role === "LEADER" && (
                <Panel title="Speler uitnodigen">
                  <ActionForm action={playAction}>
                    {key}
                    <Field label="Naam" name="name" required autoComplete="off" />
                    <Submit name="do" value="lobbyInvite" quiet>Uitnodigen</Submit>
                  </ActionForm>
                </Panel>
              )}
            </div>
            <ActionForm action={playAction}>
              {key}
              <div>
                <Submit name="do" value="lobbyLeave" quiet>
                  {mine.role === "LEADER" ? "Lobby sluiten" : "Lobby verlaten"}
                </Submit>
              </div>
            </ActionForm>
          </>
        ) : (
          <>
            <Panel title="Open lobby's" flush>
              {lobbies.length === 0 ? (
                <p className="p-4 text-mist">Er is nu geen open lobby. Begin er zelf een.</p>
              ) : (
                <ActionForm action={playAction}>
                  {key}
                  <table className="tabel">
                    <tbody>
                      {lobbies.map((l) => (
                        <tr key={l.id}>
                          <td>
                            <PlayerLink name={l.leaderName} />
                            <span className="block text-mist">
                              {l.country} · {l.members.length} van {LOBBIES[l.kind].roles.length}
                              {l.stake > 0n && ` · inzet ${formatMoney(l.stake)}`}
                            </span>
                          </td>
                          <td>
                            <div className="flex flex-wrap justify-end gap-2">
                              {l.country !== o.player.country ? (
                                <Link href="/reizen" className="link">
                                  Reis naar {l.country}
                                </Link>
                              ) : (
                                [...new Set(freeRoles(l))].map((r) => (
                                  <Submit key={r} name="do" value={`lobbyJoin:${l.id}/${r}`} disabled={wait > 0}>
                                    {LOBBY_ROLE_NAMES[r]}
                                  </Submit>
                                ))
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ActionForm>
              )}
            </Panel>
            <Panel title="Zelf beginnen">
              <ActionForm action={playAction}>
                {key}
                {betting && <Field label="Inzet per speler" name="stake" inputMode="numeric" defaultValue="5000" required />}
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" name="inviteOnly" className="mt-1 size-4 accent-lamp" />
                  <span>Alleen spelers die ik uitnodig</span>
                </label>
                <div>
                  <Submit name="do" value={`lobbyOpen:${kind}`} disabled={wait > 0}>
                    Lobby openen
                  </Submit>
                </div>
              </ActionForm>
            </Panel>
          </>
        )}
        <LogPanel kinds={kind === "CIRCUIT" ? ["RACE"] : ["GROEP"]} />
      </div>
    </>
  );
}
