import type { Metadata } from "next";
import { bioAction } from "@/app/actions";
import { ActionForm, Submit } from "@/components/forms";
import { ProfileCard } from "@/components/profile-card";
import { PageTitle, Panel } from "@/components/ui";
import { PROFILE } from "@/config/balance";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Mijn profiel" };

export default async function MyProfile() {
  const { user, player } = await requireSession();
  return (
    <>
      <PageTitle title={player.name}>Zo zien anderen je profiel.</PageTitle>
      <div className="grid gap-5">
        <ProfileCard player={player} />
        <Panel title="Profieltekst">
          <ActionForm action={bioAction}>
            <textarea
              key={player.bio}
              name="bio"
              aria-label="Profieltekst"
              rows={5}
              maxLength={PROFILE.bioMax}
              defaultValue={player.bio}
              className="veld"
            />
            <div>
              <Submit>Opslaan</Submit>
            </div>
          </ActionForm>
        </Panel>
        <Panel title="Account">
          <p className="break-words">{user.email}</p>
          <p className="text-sm text-mist">{user.emailVerifiedAt ? "Bevestigd" : "Nog niet bevestigd"}. Alleen jij ziet dit.</p>
        </Panel>
      </div>
    </>
  );
}
