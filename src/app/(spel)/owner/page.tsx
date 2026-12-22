import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { notFound } from "next/navigation";
import { ActionForm, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { COUNTRIES, RANKS } from "@/config/balance";
import { rankProgress } from "@/game/ranks";
import { ownerAllowed } from "@/server/owner";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Owner mode" };

export default async function Owner() {
  const { user, player } = await requireSession();
  if (!ownerAllowed(user)) notFound();
  const row = (label: string, field: React.ReactNode, tool: string, button: string) => (
    <ActionForm action={playAction} className="grid gap-3">
      <input type="hidden" name="key" value={randomUUID()} />
      <label className="grid gap-1.5 font-medium">
        {label}
        {field}
      </label>
      <Submit name="do" value={`owner:${tool}`} quiet>
        {button}
      </Submit>
    </ActionForm>
  );
  return (
    <>
      <PageTitle title="Owner mode">Testhulpmiddelen voor je eigen speler. Elk gebruik staat in de auditlog.</PageTitle>
      <div className="grid gap-5">
        <Panel title="Direct">
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <div className="flex flex-wrap gap-3">
              <Submit name="do" value="owner:cooldowns">Wachttijden wissen</Submit>
              <Submit name="do" value="owner:items" quiet>Alle gereedschap en vliegtuigen</Submit>
              <Submit name="do" value="owner:health" quiet>Gezondheid 100%</Submit>
              <Submit name="do" value="owner:bullets" quiet>10.000 kogels</Submit>
              <Submit name="do" value="owner:power" quiet>5.000 power</Submit>
              <Submit name="do" value="owner:family" quiet>$5.000.000 familiebank</Submit>
              <Submit name="do" value="owner:vulnerable" quiet>Bescherming weg</Submit>
              <Submit name="do" value="owner:clear" quiet>Contant geld op nul</Submit>
            </div>
          </ActionForm>
        </Panel>
        <Panel title="Instellen">
          <div className="grid gap-6 sm:grid-cols-3">
            {row("Contant geld erbij", <input name="value" inputMode="numeric" className="veld" defaultValue="1.000.000" />, "money", "Geld geven")}
            {row("Rang", <select name="value" className="veld" defaultValue={rankProgress(player.rankPoints).name}>{RANKS.map((r) => <option key={r.name}>{r.name}</option>)}</select>, "rank", "Rang zetten")}
            {row("Land", <select name="value" className="veld" defaultValue={player.country}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select>, "country", "Verplaatsen")}
          </div>
        </Panel>
      </div>
    </>
  );
}
