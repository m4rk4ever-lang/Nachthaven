import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { registerAction } from "@/app/actions";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle } from "@/components/ui";
import { PLAYER_TYPES, PROFILE, SECURITY } from "@/config/balance";
import { SITE } from "@/config/site";
import { currentSession } from "@/server/web";

export const metadata: Metadata = { title: "Account maken" };

export default async function Register({ searchParams }: { searchParams: Promise<{ via?: string | string[] }> }) {
  if (await currentSession()) redirect("/hoofdkwartier");
  const { via } = await searchParams;
  return (
    <>
      <PageTitle title="Account maken">Je speelt meteen. Je e-mailadres bevestigen kan later.</PageTitle>
      <ActionForm toast={false} action={registerAction} className="grid gap-5">
        <Field
          label="Spelersnaam"
          name="name"
          required
          minLength={PROFILE.nameMin}
          maxLength={PROFILE.nameMax}
          pattern="[A-Za-z0-9_\-]+"
          autoComplete="username"
          hint="Letters, cijfers, - en _. Iedereen ziet deze naam."
        />
        <Field label="E-mailadres" name="email" type="email" required autoComplete="email" hint="Andere spelers zien dit niet." />
        <Field
          label="Wachtwoord"
          name="password"
          type="password"
          required
          minLength={SECURITY.passwordMin}
          maxLength={SECURITY.passwordMax}
          autoComplete="new-password"
          hint={`Minimaal ${SECURITY.passwordMin} tekens.`}
        />
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 font-medium">Kies je type</legend>
          {Object.entries(PLAYER_TYPES).map(([id, type], i) => (
            <label
              key={id}
              className="flex cursor-pointer gap-3 rounded border border-lijn bg-kade p-3 has-checked:border-lamp"
            >
              <input type="radio" name="type" value={id} required defaultChecked={i === 0} className="mt-1 size-4 accent-lamp" />
              <span>
                <span className="block font-semibold">{type.name}</span>
                <span className="text-sm text-mist">{type.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" name="adult" required className="mt-1 size-4 accent-lamp" />
          <span>Ik ben {SITE.minimumAge} jaar of ouder.</span>
        </label>
        <input type="hidden" name="referrer" value={typeof via === "string" ? via : ""} />
        <Submit>Account maken</Submit>
      </ActionForm>
      <p className="mt-6 text-mist">
        Heb je al een account?{" "}
        <Link href="/inloggen" className="link">
          Inloggen
        </Link>
      </p>
    </>
  );
}
