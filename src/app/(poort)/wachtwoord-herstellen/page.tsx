import type { Metadata } from "next";
import { resetAction } from "@/app/actions";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle } from "@/components/ui";
import { SECURITY } from "@/config/balance";

export const metadata: Metadata = { title: "Nieuw wachtwoord" };

export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  return (
    <>
      <PageTitle title="Nieuw wachtwoord">Je wordt daarna op alle apparaten uitgelogd.</PageTitle>
      <ActionForm toast={false} action={resetAction} className="grid gap-5">
        <input type="hidden" name="token" value={token} />
        <Field
          label="Nieuw wachtwoord"
          name="password"
          type="password"
          required
          minLength={SECURITY.passwordMin}
          autoComplete="new-password"
          hint={`Minimaal ${SECURITY.passwordMin} tekens.`}
        />
        <Submit>Wachtwoord opslaan</Submit>
      </ActionForm>
    </>
  );
}
