import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { friendAction } from "@/app/actions";
import { ActionForm, Submit } from "@/components/forms";
import { ProfileCard } from "@/components/profile-card";
import { PageTitle } from "@/components/ui";
import { db } from "@/server/db";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Speler" };

export default async function PlayerPage({ params }: { params: Promise<{ naam: string }> }) {
  const { player: me } = await requireSession();
  const { naam } = await params;
  const player = await db.player.findUnique({ where: { nameKey: decodeURIComponent(naam).toLowerCase() } });
  if (!player) notFound();
  return (
    <>
      <PageTitle title={player.name} />
      <div className="grid gap-5">
        <ProfileCard player={player} />
        {player.id !== me.id && (
          <ActionForm action={friendAction}>
            <input type="hidden" name="name" value={player.name} />
            <div>
              <Submit quiet>Vriend toevoegen</Submit>
            </div>
          </ActionForm>
        )}
      </div>
    </>
  );
}
