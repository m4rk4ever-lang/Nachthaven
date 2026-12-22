import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { moveAction, transferAction } from "@/app/actions";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { formatDateTime, formatMoney } from "@/game/format";
import { db } from "@/server/db";
import { getOverview } from "@/server/overview";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Bank" };

const REASONS: Record<string, string> = {
  STARTGELD: "Startgeld",
  MISDAAD: "Misdaad",
  STORTING: "Storting",
  OPNAME: "Opname",
  OVERBOEKING: "Overboeking",
  REFERRAL: "Uitnodiging",
  GIJZELING: "Gijzeling",
  AANKOOP: "Winkel",
  AUTO_GEKOCHT: "Auto gekocht",
  AUTO_VERKOCHT: "Auto verkocht",
  REPARATIE: "Reparatie",
  UITGEKOCHT: "Uitgekocht",
  SMOKKEL_INKOOP: "Smokkel, inkoop",
  SMOKKEL_VERKOOP: "Smokkel, verkoop",
  PIMPEN: "Pimpen",
  OWNER: "Owner mode",
  CASINO: "Casino",
  CASINO_INZET: "Casino, inzet",
  CASINO_UITSLAG: "Casino, uitslag",
  CASINO_OBJECT: "Casino-object",
  VOORWERPEN: "Voorwerpen",
  EIGENDOM_GEKOCHT: "Eigendom gekocht",
  EIGENDOM_VERKOCHT: "Eigendom verkocht",
  SPOT_GEKOCHT: "Spot gekocht",
  SPOT_GEBOUWD: "Gebouwd op spot",
  SPOTS: "Opbrengst spots",
  LAND_GEKOCHT: "Land gekocht",
  LAND: "Opbrengst land",
  LANDOWNER_OVERVAL: "Landowner overvallen",
  AANDELEN_GEKOCHT: "Aandelen gekocht",
  AANDELEN_VERKOCHT: "Aandelen verkocht",
  MARKTPLAATS: "Marktplaats",
  LOTEN: "Loten",
  LOTERIJ: "Loterij gewonnen",
  STRAATRACE: "Straatrace",
  RACE: "Race",
  CIRCUIT: "Circuit",
  TUNEN: "Tunen",
  HANDJEDRUK: "Handjedruk",
  UITDAGING_INZET: "Uitdaging, inzet",
  UITDAGING_TERUG: "Uitdaging, terug",
  HEROIC_BATTLE: "Heroic battle",
  GROEP_KOSTEN: "Groepsactie, kosten",
  GROEP_BUIT: "Groepsactie, buit",
  FAMILIE_OPGERICHT: "Familie opgericht",
  FAMILIE_STORTING: "Naar familiebank",
  FAMILIE_UITBETALING: "Van familiebank",
  UURLOON: "Uurloon familie",
  ATTACK: "Attack",
  MOORD: "Moord",
  DETECTIVE: "Detective",
  SCHIETBAAN: "Schietbaan",
  KOGELS: "Kogelfabriek",
  POLITIE: "Politie",
  ZIEKENHUIS: "Ziekenhuis",
  BESCHERMING: "Bescherming",
  ONDERDUIKEN: "Onderduiken",
  WONING: "Woning",
  LIJFWACHT: "Lijfwacht",
  PREMIE: "Premie gekregen",
  PREMIE_GEPLAATST: "Premie geplaatst",
  PREMIE_AFGEKOCHT: "Premie afgekocht",
  PREMIE_ACHTERHAALD: "Plaatser achterhaald",
};

export default async function Bank() {
  const { user, player } = await requireSession();
  const [o, entries] = await Promise.all([
    getOverview(player.id),
    db.ledgerEntry.findMany({
      where: { account: { playerId: player.id } },
      orderBy: { id: "desc" },
      take: 30,
      include: { transaction: true, account: { select: { kind: true } } },
    }),
  ]);
  const amount = { name: "amount", inputMode: "numeric", autoComplete: "off", required: true } as const;
  return (
    <>
      <PageTitle scene="bank" title="Bank">
        {o.jail ? "Je zit in de gevangenis. De bank is dicht tot je vrij bent." : "Bij een Attack verlies je alleen contant geld. Ga je dood, dan ben je ook je bankgeld kwijt."}
      </PageTitle>
      <div className="grid gap-5">
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Panel title="Storten of opnemen">
            <ActionForm action={moveAction}>
              <input type="hidden" name="key" value={randomUUID()} />
              <Field label="Bedrag" {...amount} defaultValue={o.cash > 0n ? String(o.cash) : ""} />
              <div className="grid grid-cols-2 gap-3">
                <Submit name="direction" value="deposit" disabled={!!o.jail}>Storten</Submit>
                <Submit name="direction" value="withdraw" quiet disabled={!!o.jail}>Opnemen</Submit>
              </div>
            </ActionForm>
          </Panel>
          <Panel title="Overmaken aan een speler">
            {user.emailVerifiedAt ? (
              <ActionForm action={transferAction}>
                <input type="hidden" name="key" value={randomUUID()} />
                <Field label="Speler" name="recipient" required autoComplete="off" />
                <Field label="Bedrag" {...amount} hint="Gaat van je bank naar de bank van de ander." />
                <Submit disabled={!!o.jail}>Overmaken</Submit>
              </ActionForm>
            ) : (
              <p className="text-mist">Bevestig eerst je e-mailadres. De link staat in je mail.</p>
            )}
          </Panel>
        </div>
        <Panel title="Laatste mutaties" flush>
          <table className="tabel">
            <thead>
              <tr>
                <th>Wanneer</th>
                <th>Wat</th>
                <th>Rekening</th>
                <th className="text-right">Bedrag</th>
                <th className="text-right">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={String(e.id)}>
                  <td className="whitespace-nowrap text-mist">{formatDateTime(e.transaction.createdAt)}</td>
                  <td>
                    {REASONS[e.transaction.reason] ?? e.transaction.reason}
                    {e.transaction.memo && <span className="text-mist"> · {e.transaction.memo}</span>}
                  </td>
                  <td>{e.account.kind === "CASH" ? "Contant" : "Bank"}</td>
                  <td className={`text-right ${e.amount > 0n ? "text-goed" : ""}`}>{formatMoney(e.amount)}</td>
                  <td className="text-right">{formatMoney(e.balanceAfter ?? 0n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </>
  );
}
