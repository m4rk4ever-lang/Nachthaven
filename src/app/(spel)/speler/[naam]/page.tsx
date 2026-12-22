import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { friendAction, playAction, transferAction } from "@/app/actions";
import { Countdown } from "@/components/countdown";
import { ActionForm, Field, Submit } from "@/components/forms";
import { ProfileCard } from "@/components/profile-card";
import { PageTitle, Panel } from "@/components/ui";
import { BOUNTY, DETECTIVE } from "@/config/balance";
import { attackChanceBp } from "@/game/combat";
import { formatChance, formatMoney, formatNumber } from "@/game/format";
import { buyoutPrice } from "@/game/jail";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Speler" };

export default async function PlayerPage({ params }: { params: Promise<{ naam: string }> }) {
  const { user, player: me } = await requireSession();
  const { naam } = await params;
  const player = await db.player.findUnique({ where: { nameKey: decodeURIComponent(naam).toLowerCase() } });
  if (!player) notFound();
  if (player.id === me.id) {
    return (
      <>
        <PageTitle title={player.name}>Dit ben jij.</PageTitle>
        <ProfileCard player={player} />
      </>
    );
  }
  const o = await getOverview(me.id);
  const [jail, friendship] = await Promise.all([
    db.jailStay.findFirst({ where: { playerId: player.id, until: { gt: new Date(o.now) } }, orderBy: { until: "desc" } }),
    db.friendship.findFirst({ where: { OR: [{ requesterId: me.id, addresseeId: player.id }, { requesterId: player.id, addresseeId: me.id }] } }),
  ]);
  const on = (d: Date | null) => d !== null && d.getTime() > o.now;
  const attackWait = Math.max(o.readyAt("attack") ?? 0, o.jail?.until ?? 0);
  const shootWait = Math.max(o.readyAt("shoot") ?? 0, o.jail?.until ?? 0);
  const noAttack =
    player.power >= o.player.power ? "Deze speler heeft evenveel of meer power dan jij." : on(player.newcomerUntil) ? "Beschermd als nieuwkomer." : on(player.protectedUntil) ? "Heeft bescherming." : on(player.hiddenUntil) ? "Is ondergedoken." : null;
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  const target = <input type="hidden" name="target" value={player.name} />;
  return (
    <>
      <PageTitle title={player.name} />
      <div className="grid gap-5">
        <ProfileCard player={player} />
        {jail && (
          <Panel title="Zit in de gevangenis">
            <ActionForm action={playAction}>
              {key}
              <p>
                Nog <Countdown key={jail.until.getTime()} until={jail.until.getTime()} now={o.now} done="even" />, voor: {jail.reason}.
              </p>
              <div className="flex flex-wrap gap-3">
                <Submit name="do" value={`breakout:${player.id}`} disabled={!!o.jail}>Uitbreken</Submit>
                <Submit name="do" value={`buyout:${player.id}`} quiet disabled={!!o.jail}>
                  Uitkopen, {formatMoney(buyoutPrice((jail.until.getTime() - o.now) / 1_000))}
                </Submit>
              </div>
            </ActionForm>
          </Panel>
        )}
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Panel title="Attack">
            <ActionForm action={playAction}>
              {key}
              <p className="text-mist">{noAttack ?? `Steel contant geld. Je kans is ${formatChance(attackChanceBp(o.player.power, player.power))}.`}</p>
              <Submit name="do" value={`attack:${player.name}`} disabled={noAttack !== null || attackWait > 0}>
                {attackWait > 0 ? <Countdown key={attackWait} until={attackWait} now={o.now} /> : "Aanvallen"}
              </Submit>
            </ActionForm>
          </Panel>
          <Panel title="Geld overmaken">
            <ActionForm action={transferAction}>
              {key}
              <input type="hidden" name="recipient" value={player.name} />
              <Field label="Bedrag" name="amount" inputMode="numeric" required autoComplete="off" hint={user.emailVerifiedAt ? "Van je bank." : "Bevestig eerst je e-mailadres."} />
              <Submit disabled={!user.emailVerifiedAt || !!o.jail}>Overmaken</Submit>
            </ActionForm>
          </Panel>
          <Panel title="Schieten">
            <ActionForm action={playAction}>
              {key}
              {target}
              <Field label="Kogels" name="bullets" inputMode="numeric" required autoComplete="off" hint={`Je hebt er ${formatNumber(o.player.bullets)}. Jullie moeten in hetzelfde land zijn.`} />
              <Submit name="do" value="murder" disabled={shootWait > 0}>
                {shootWait > 0 ? <Countdown key={shootWait} until={shootWait} now={o.now} /> : "Schieten"}
              </Submit>
            </ActionForm>
          </Panel>
          <Panel title="Detective">
            <ActionForm action={playAction}>
              {key}
              {target}
              <label className="grid gap-1.5 font-medium">
                Hoe lang zoeken
                <select name="hours" className="veld">
                  {DETECTIVE.hours.map((h) => (
                    <option key={h} value={h}>
                      {h} uur, {formatMoney(DETECTIVE.pricePerHour * BigInt(h))}
                    </option>
                  ))}
                </select>
              </label>
              <Submit name="do" value="detective" disabled={!!o.jail}>Huren</Submit>
            </ActionForm>
          </Panel>
          <Panel title="Premie">
            <ActionForm action={playAction}>
              {key}
              {target}
              <Field label="Bedrag" name="amount" inputMode="numeric" required autoComplete="off" hint={`Minimaal ${formatMoney(BOUNTY.min)}, contant.`} />
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" name="anonymous" className="mt-1 size-4 accent-lamp" />
                <span>Anoniem, 25% extra</span>
              </label>
              <Submit name="do" value="bounty" disabled={!!o.jail}>Premie plaatsen</Submit>
            </ActionForm>
          </Panel>
          <Panel title="Vriendschap">
            <ActionForm action={friendAction}>
              <input type="hidden" name="name" value={player.name} />
              {friendship?.status === "ACCEPTED" ? (
                <p>Jullie zijn vrienden.</p>
              ) : (
                <Submit quiet disabled={friendship?.requesterId === me.id}>
                  {friendship?.requesterId === me.id ? "Verzoek verstuurd" : "Vriend toevoegen"}
                </Submit>
              )}
            </ActionForm>
          </Panel>
        </div>
      </div>
    </>
  );
}
