import type { Tx } from "./db";
import { GameError } from "./errors";

/** Alleen aanroepen met een gelockte speler. */
export async function ownedItems(tx: Tx, playerId: string): Promise<(id: string) => number> {
  const items = await tx.item.findMany({ where: { playerId } });
  return (id) => items.find((i) => i.itemId === id)?.quantity ?? 0;
}

export async function changeItem(tx: Tx, playerId: string, itemId: string, by: number): Promise<void> {
  const id = { playerId_itemId: { playerId, itemId } };
  const quantity = ((await tx.item.findUnique({ where: id }))?.quantity ?? 0) + by;
  if (quantity < 0) throw new GameError("Zoveel heb je er niet.");
  await tx.item.upsert({ where: id, create: { playerId, itemId, quantity }, update: { quantity } });
}
