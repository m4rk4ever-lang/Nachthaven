import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import { ActionForm, Field, Submit } from "@/components/forms";
import { NoFamily } from "@/components/no-family";
import { PageTitle, Panel } from "@/components/ui";
import { FAMILY } from "@/config/balance";
import { may, wagePerMember } from "@/game/family";
import { formatDateTime, formatMoney, formatNumber } from "@/game/format";
import { db } from "@/server/db";
import { membershipOf } from "@/server/family";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Familiebank" };

const REASONS: Record<string, string> = {
  FAMILIE_STORTING: "Storting",
  FAMILIE_UITBETALING: "Uitbetaling",
  FAMILIE_BOUW: "Bouwen",
  FAMILIE_ENERGIE: "Energie",
  FAMILIE_INKOMSTEN: "Inkomsten",
  FAMILIE_GEVALLEN: "Oorlogsbuit",
  UURLOON: "Uurloon",
  OWNER: "Owner mode",
};

export default async function FamilyBank() {
  const { player } = await requireSession();
  const mine = await membershipOf(player.id);
  if (!mine) return <NoFamily />;
  const { family, role } = mine;
  const [members, entries] = await Promise.all([
    db.familyMember.count({ where: { familyId: family.id } }),
    db.ledgerEntry.findMany({ where: { accountId: family.account!.id }, orderBy: { id: "desc" }, take: 25, include: { transaction: true } }),
  ]);
  const amount = { name: "amount", inputMode: "numeric", autoComplete: "off", required: true } as const;
  const key = <input type="hidden" name="key" value={randomUUID()} />;
  return (
    <>
      <PageTitle scene="bank" title="Familiebank">
        Er staat {formatMoney(family.account!.balance)} op de bank.
      </PageTitle>
      <div className="grid gap-5">
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Panel title="Storten">
            <ActionForm action={playAction}>
              {key}
              <input type="hidden" name="name" value={family.name} />
              <Field label="Bedrag" {...amount} hint="Gaat van je eigen bank." />
              <Submit name="do" value="familyDeposit">Storten</Submit>
            </ActionForm>
          </Panel>
          {may(role, "payout") && (
            <Panel title="Uitbetalen aan een lid">
              <ActionForm action={playAction}>
                {key}
                <Field label="Lid" name="name" required autoComplete="off" />
                <Field label="Bedrag" {...amount} hint="Politie krijgt het op de bank, drugsdealers deels contant, wetenschappers contant." />
                <Submit name="do" value="familyPay">Uitbetalen</Submit>
              </ActionForm>
            </Panel>
          )}
          <Panel title="Uurloon">
            <ActionForm action={playAction}>
              {key}
              <p>
                {formatNumber(family.shares)} aandelen x {formatMoney(family.wagePerShare)}, verdeeld over {members} {members === 1 ? "lid" : "leden"}:{" "}
                <strong>{formatMoney(wagePerMember(family.shares, family.wagePerShare, members))} per uur</strong>.
              </p>
              {may(role, "wage") && (
                <>
                  <Field key={String(family.wagePerShare)} label="Bedrag per aandeel" {...amount} defaultValue={String(family.wagePerShare)} hint={`Maximaal ${formatMoney(FAMILY.maxWagePerShare)}. Zonder energie wordt er niets betaald.`} />
                  <Submit name="do" value="familyWage">Opslaan</Submit>
                </>
              )}
            </ActionForm>
          </Panel>
        </div>
        <Panel title="Laatste mutaties" flush>
          {entries.length === 0 ? (
            <p className="p-4 text-mist">Nog geen mutaties.</p>
          ) : (
            <table className="tabel">
              <tbody>
                {entries.map((e) => (
                  <tr key={String(e.id)}>
                    <td className="whitespace-nowrap text-mist">{formatDateTime(e.transaction.createdAt)}</td>
                    <td>
                      {REASONS[e.transaction.reason] ?? e.transaction.reason}
                      <span className="text-mist"> · {e.transaction.memo}</span>
                    </td>
                    <td className={`text-right ${e.amount > 0n ? "text-goed" : ""}`}>{formatMoney(e.amount)}</td>
                    <td className="text-right">{formatMoney(e.balanceAfter ?? 0n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </>
  );
}
