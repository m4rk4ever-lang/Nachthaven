import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
import { ActionForm, Field, Notice, Submit } from "@/components/forms";
import { PageTitle } from "@/components/ui";
import { currentSession } from "@/server/web";

export const metadata: Metadata = { title: "Inloggen" };

export default async function Login({ searchParams }: { searchParams: Promise<{ hersteld?: string }> }) {
  if (await currentSession()) redirect("/hoofdkwartier");
  const { hersteld } = await searchParams;
  return (
    <>
      <PageTitle title="Inloggen" />
      {hersteld && (
        <div className="mb-5">
          <Notice state={{ tone: "goed", message: "Je wachtwoord is gewijzigd. Log opnieuw in." }} />
        </div>
      )}
      <ActionForm toast={false} action={loginAction} className="grid gap-5">
        <Field label="E-mailadres" name="email" type="email" required autoComplete="email" />
        <Field label="Wachtwoord" name="password" type="password" required autoComplete="current-password" />
        <Submit>Inloggen</Submit>
      </ActionForm>
      <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
        <Link href="/wachtwoord-vergeten" className="link">
          Wachtwoord vergeten
        </Link>
        <Link href="/registreren" className="link">
          Account maken
        </Link>
      </p>
    </>
  );
}
