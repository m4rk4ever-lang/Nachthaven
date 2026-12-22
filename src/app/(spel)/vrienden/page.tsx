import type { Metadata } from "next";
import Link from "next/link";
import { friendAction } from "@/app/actions";
import { ActionForm, Field, Submit } from "@/components/forms";
import { PageTitle, Panel } from "@/components/ui";
import { rankProgress } from "@/game/ranks";
import { db } from "@/server/db";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Vrienden" };

export default async function Friends() {
  const { player } = await requireSession();
  const select = { select: { name: true, rankPoints: true } };
  const all = await db.friendship.findMany({
    where: { OR: [{ requesterId: player.id }, { addresseeId: player.id }] },
    include: { requester: select, addressee: select },
    orderBy: { createdAt: "desc" },
  });
  const rows = all.map((f) => {
    const mine = f.requesterId === player.id;
    return { id: f.id, other: mine ? f.addressee : f.requester, status: f.status === "ACCEPTED" ? "friend" : mine ? "sent" : "received" };
  });
  const list = (title: string, status: string, remove: string) => {
    const items = rows.filter((r) => r.status === status);
    if (items.length === 0 && status !== "friend") return null;
    return (
      <Panel title={title} flush>
        {items.length === 0 ? (
          <p className="p-4 text-mist">Je hebt nog geen vrienden. Voeg hierboven iemand toe.</p>
        ) : (
          <ul className="divide-y divide-lijn/60">
            {items.map(({ id, other }) => (
              <li key={id} className="px-4 py-2.5">
                <ActionForm action={friendAction} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="id" value={id} />
                  <span className="flex-1">
                    <Link href={`/speler/${other.name}`} className="link">
                      {other.name}
                    </Link>{" "}
                    <span className="text-sm text-mist">{rankProgress(other.rankPoints).name}</span>
                  </span>
                  {status === "received" && <Submit name="do" value="accept">Accepteren</Submit>}
                  <Submit name="do" value="remove" quiet>{remove}</Submit>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );
  };
  return (
    <>
      <PageTitle scene="spelers" title="Vrienden" />
      <div className="grid gap-5">
        <Panel title="Vriend toevoegen">
          <ActionForm action={friendAction}>
            <Field label="Spelersnaam" name="name" required autoComplete="off" />
            <div>
              <Submit>Verzoek sturen</Submit>
            </div>
          </ActionForm>
        </Panel>
        {list("Verzoeken aan jou", "received", "Weigeren")}
        {list("Je vrienden", "friend", "Verwijderen")}
        {list("Verstuurd", "sent", "Intrekken")}
      </div>
    </>
  );
}
