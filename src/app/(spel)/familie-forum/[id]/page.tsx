import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { playAction } from "@/app/actions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Submit } from "@/components/forms";
import { NoFamily } from "@/components/no-family";
import { PageTitle, Panel } from "@/components/ui";
import { FAMILY_FORUM } from "@/config/balance";
import { formatDateTime } from "@/game/format";
import { db } from "@/server/db";
import { membershipOf } from "@/server/family";
import { requireSession } from "@/server/web";

export const metadata: Metadata = { title: "Familieforum" };

export default async function Topic({ params }: { params: Promise<{ id: string }> }) {
  const { player } = await requireSession();
  const { id } = await params;
  const mine = await membershipOf(player.id);
  if (!mine) return <NoFamily />;
  const author = { author: { select: { name: true } } };
  // Zoeken binnen de eigen familie: een geraden adres van een andere familie geeft niets.
  const topic = /^[0-9a-f-]{36}$/i.test(id)
    ? await db.familyPost.findFirst({
        where: { id, familyId: mine.familyId, topicId: null },
        include: { ...author, replies: { include: author, orderBy: { createdAt: "asc" }, take: 200 } },
      })
    : null;
  if (!topic) notFound();
  return (
    <>
      <PageTitle title={topic.title}>
        <Link href="/familie-forum" className="link">
          Terug naar het forum
        </Link>
      </PageTitle>
      <div className="grid gap-4">
        {[topic, ...topic.replies].map((p) => (
          <Panel key={p.id}>
            <p className="mb-2 text-sm text-mist">
              <strong className="text-tekst">{p.author.name}</strong>, {formatDateTime(p.createdAt)}
            </p>
            <p className="break-words whitespace-pre-wrap">{p.body}</p>
          </Panel>
        ))}
        <Panel title="Reageren">
          <ActionForm action={playAction}>
            <input type="hidden" name="key" value={randomUUID()} />
            <textarea name="body" aria-label="Reactie" required rows={4} maxLength={FAMILY_FORUM.bodyMax} className="veld" />
            <div>
              <Submit name="do" value={`familyPost:${topic.id}`}>Plaatsen</Submit>
            </div>
          </ActionForm>
        </Panel>
      </div>
    </>
  );
}
