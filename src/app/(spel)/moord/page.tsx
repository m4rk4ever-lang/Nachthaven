import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { Countdown } from "@/components/countdown";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { DETECTIVE } from "@/config/balance";
import { formatMoney, formatNumber } from "@/game/format";
import { detectiveReports } from "@/server/combat";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Moord" };

export default async function Murder() {
  const { player } = await requireSession();
  const o = await getOverview(player.id);
  const reports = await detectiveReports(player.id, new Date(o.now));
  const wait = Math.max(o.readyAt("shoot") ?? 0, o.jail?.until ?? 0);
  return (
    <>
      <PageTitle scene="moord" title="Moord">
        Je moet in hetzelfde land zijn als je doelwit. Rang, woning en lijfwachten van het doelwit bepalen hoeveel kogels je nodig hebt.
        Moordervaring verlaagt dat aantal.
      </PageTitle>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Schieten">
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <Field label="Doelwit" name="target" required autoComplete="off" />
            <Field
              label="Kogels"
              name="bullets"
              inputMode="numeric"
              required
              autoComplete="off"
              hint={`Je hebt er ${formatNumber(o.player.bullets)}. Ze zijn altijd weg, ook als het er te weinig zijn.`}
            />
            <p className="text-sm text-mist">
              Moordervaring {o.player.murderBp / 100}%. Je bent in {o.player.country}.
            </p>
            <Submit name="do" value="murder" disabled={wait > 0}>
              {wait > 0 ? <Countdown key={wait} until={wait} now={o.now} /> : "Schieten"}
            </Submit>
          </ActionForm>
        </Panel>
        <Panel title="Detective huren">
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <Field label="Wie zoek je?" name="target" required autoComplete="off" />
            <label className="grid gap-1.5 font-medium">
              Hoe lang
              <select name="hours" className="veld">
                {DETECTIVE.hours.map((h) => (
                  <option key={h} value={h}>
                    {h} uur, {formatMoney(DETECTIVE.pricePerHour * BigInt(h))}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-sm text-mist">Hoe langer hij zoekt, hoe groter de kans. Na vondst volgt hij het doelwit {DETECTIVE.followHours} uur.</p>
            <Submit name="do" value="detective" disabled={!!o.jail}>
              Huren
            </Submit>
          </ActionForm>
        </Panel>
      </div>
      {reports.length > 0 && (
        <div className="mt-5">
          <Panel title="Detectives" flush>
            <table className="tabel">
              <tbody>
                {reports.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold">{r.name}</td>
                    <td>
                      {r.state === "searching" && "Zoekt nog"}
                      {r.state === "failed" && "Niet gevonden"}
                      {r.state === "over" && "Volgt niet meer"}
                      {r.state === "found" && (r.country ? `Is nu in ${r.country}` : "Spoor kwijt, waarschijnlijk ondergedoken")}
                    </td>
                    <td className="text-right text-mist">
                      {(r.state === "searching" || r.state === "found") && <Countdown key={r.until.getTime()} until={r.until.getTime()} now={o.now} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      )}
    </>
  );
}
