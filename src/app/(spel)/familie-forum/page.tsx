import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { ActionForm, Field, Submit } from "@/components/forms";
import { NoFamily } from "@/components/no-family";
import { PageTitle, Panel } from "@/components/ui";
import { FAMILY_FORUM } from "@/config/balance";
import { formatDateTime } from "@/game/format";
import { db } from "@/server/db";
import { membershipOf } from "@/server/family";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Familieforum" };

export default async function Forum() {
  const { player } = await requireSession();
  const mine = await membershipOf(player.id);
  if (!mine) return <NoFamily />;
  const topics = await db.familyPost.findMany({
    where: { familyId: mine.familyId, topicId: null },
    include: { author: { select: { name: true } }, _count: { select: { replies: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return (
    <>
      <PageTitle title="Familieforum">Alleen leden van {mine.family.name} kunnen dit lezen.</PageTitle>
      <div className="grid gap-5">
        <Panel flush>
          {topics.length === 0 ? (
            <p className="p-4 text-mist">Nog geen onderwerpen. Begin hieronder.</p>
          ) : (
            <table className="tabel">
              <tbody>
                {topics.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/familie-forum/${t.id}`} className="link">
                        {t.title}
                      </Link>
                      <span className="block text-mist">
                        {t.author.name}, {formatDateTime(t.createdAt)}
                      </span>
                    </td>
                    <td className="text-right">{t._count.replies} {t._count.replies === 1 ? "reactie" : "reacties"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Nieuw onderwerp">
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <Field label="Titel" name="title" required maxLength={FAMILY_FORUM.titleMax} autoComplete="off" />
            <label className="grid gap-1.5 font-medium">
              Bericht
              <textarea name="body" required rows={5} maxLength={FAMILY_FORUM.bodyMax} className="veld font-normal" />
            </label>
            <div>
              <Submit name="do" value="familyPost">Plaatsen</Submit>
            </div>
          </ActionForm>
        </Panel>
      </div>
    </>
  );
}
