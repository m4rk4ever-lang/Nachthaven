import { FRIENDS, PROFILE } from "@/config/balance";
import type { ActionResult } from "./action";
import { lockPlayers } from "./action";
import type { Ctx } from "./context";
import { db } from "./db";
import { GameError } from "./errors";

const pair = (a: string, b: string) => ({
  OR: [
    { requesterId: a, addresseeId: b },
    { requesterId: b, addresseeId: a },
  ],
});

export async function requestFriend(ctx: Ctx, playerId: string, name: string): Promise<ActionResult> {
  const target = await db.player.findUnique({ where: { nameKey: name.trim().toLowerCase() } });
  if (!target) throw new GameError("Deze speler bestaat niet.");
  if (target.id === playerId) throw new GameError("Je kunt jezelf niet toevoegen.");
  return db.$transaction(async (tx) => {
    await lockPlayers(tx, [playerId, target.id]);
    const existing = await tx.friendship.findFirst({ where: pair(playerId, target.id) });
    if (existing?.status === "ACCEPTED") throw new GameError(`${target.name} is al je vriend.`);
    if (existing?.requesterId === playerId) throw new GameError("Je verzoek staat al open.");
    if (existing) {
      // De ander had jou al gevraagd: meteen vrienden.
      await tx.friendship.update({ where: { id: existing.id }, data: { status: "ACCEPTED" } });
      return { tone: "goed", message: `${target.name} is nu je vriend.` };
    }
    const count = await tx.friendship.count({ where: { OR: [{ requesterId: playerId }, { addresseeId: playerId, status: "ACCEPTED" }] } });
    if (count >= FRIENDS.maxPerPlayer) throw new GameError("Je vriendenlijst is vol.");
    await tx.friendship.create({ data: { requesterId: playerId, addresseeId: target.id, createdAt: ctx.now() } });
    return { tone: "goed", message: `Verzoek verstuurd naar ${target.name}.` };
  });
}

export async function acceptFriend(playerId: string, friendshipId: string): Promise<ActionResult> {
  const { count } = await db.friendship.updateMany({
    where: { id: friendshipId, addresseeId: playerId, status: "PENDING" },
    data: { status: "ACCEPTED" },
  });
  if (count === 0) throw new GameError("Dit verzoek bestaat niet meer.");
  return { tone: "goed", message: "Verzoek geaccepteerd." };
}

/** Weigeren, intrekken of ontvrienden. Beide kanten mogen dit. */
export async function removeFriend(playerId: string, friendshipId: string): Promise<ActionResult> {
  const { count } = await db.friendship.deleteMany({
    where: { id: friendshipId, OR: [{ requesterId: playerId }, { addresseeId: playerId }] },
  });
  if (count === 0) throw new GameError("Deze vriendschap bestaat niet meer.");
  return { tone: "neutraal", message: "Verwijderd." };
}

export async function updateBio(playerId: string, bio: string): Promise<ActionResult> {
  const text = bio.replaceAll("\r\n", "\n").trim();
  if (text.length > PROFILE.bioMax) throw new GameError(`Gebruik maximaal ${PROFILE.bioMax} tekens.`);
  await db.player.update({ where: { id: playerId }, data: { bio: text } });
  return { tone: "goed", message: "Profiel opgeslagen." };
}
