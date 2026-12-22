import type { Metadata } from "next";
import { forgotAction } from "@/app/actions";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle } from "@/components/ui";

export const metadata: Metadata = { title: "Wachtwoord vergeten" };

export default function Forgot() {
  return (
    <>
      <PageTitle title="Wachtwoord vergeten">Vul je e-mailadres in. Je krijgt een link om een nieuw wachtwoord te kiezen.</PageTitle>
      <ActionForm toast={false} action={forgotAction} className="grid gap-5">
        <Field label="E-mailadres" name="email" type="email" required autoComplete="email" />
        <Submit>Link sturen</Submit>
      </ActionForm>
    </>
  );
}
