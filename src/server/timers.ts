import { COOLDOWNS, type CooldownAction } from "@/config/balance";
import { formatDuration } from "@/game/format";
import type { Tx } from "./db";
import { GameError } from "./errors";

const secondsLeft = (until: Date, now: Date) => (until.getTime() - now.getTime()) / 1_000;

/** Alleen aanroepen met een gelockte speler. */
export async function useCooldown(tx: Tx, playerId: string, action: CooldownAction, now: Date, seconds: number = COOLDOWNS[action].seconds) {
  const id = { playerId_action: { playerId, action } };
  const current = await tx.cooldown.findUnique({ where: id });
  if (current && current.readyAt > now) {
    throw new GameError(`Wacht nog ${formatDuration(secondsLeft(current.readyAt, now))}.`);
  }
  const readyAt = new Date(now.getTime() + seconds * 1_000);
  await tx.cooldown.upsert({ where: id, create: { playerId, action, readyAt }, update: { readyAt } });
}

/** Wie is ondergedoken, blijft binnen. */
export function assertNotHidden(player: { hiddenUntil: Date | null }, now: Date) {
  if (player.hiddenUntil && player.hiddenUntil > now) {
    throw new GameError(`Je bent ondergedoken, nog ${formatDuration(secondsLeft(player.hiddenUntil, now))}. Kom eerst tevoorschijn.`);
  }
}

export async function assertFree(tx: Tx, playerId: string, now: Date) {
  const stay = await tx.jailStay.findFirst({ where: { playerId, until: { gt: now } }, orderBy: { until: "desc" } });
  if (stay) throw new GameError(`Je zit in de gevangenis, nog ${formatDuration(secondsLeft(stay.until, now))}.`);
}
