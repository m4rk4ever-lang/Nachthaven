import type { Metadata } from "next";
import Link from "next/link";
import { verifyAction } from "@/app/actions";
import { ActionForm, Submit } from "@/components/forms";
import { PageTitle } from "@/components/ui";

export const metadata: Metadata = { title: "E-mailadres bevestigen" };

/** Met een knop: mailscanners die links openen, verbruiken het token zo niet. */
export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  return (
    <>
      <PageTitle title="E-mailadres bevestigen" />
      <ActionForm toast={false} action={verifyAction}>
        <input type="hidden" name="token" value={token} />
        <Submit>Bevestigen</Submit>
      </ActionForm>
      <p className="mt-6">
        <Link href="/hoofdkwartier" className="link">
          Naar het spel
        </Link>
      </p>
    </>
  );
}
