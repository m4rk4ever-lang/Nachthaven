import "server-only";
import { cache } from "react";
import type { CooldownAction } from "@/config/balance";
import { rankProgress } from "@/game/ranks";
import { db } from "./db";

/** Alles voor de statusbalk en het hoofdkwartier. Eén keer per pagina opgehaald. */
export const getOverview = cache(async (playerId: string) => {
  const now = new Date();
  const [player, cooldowns, jail] = await Promise.all([
    db.player.findUniqueOrThrow({ where: { id: playerId }, include: { accounts: true, items: true } }),
    db.cooldown.findMany({ where: { playerId, readyAt: { gt: now } } }),
    db.jailStay.findFirst({ where: { playerId, until: { gt: now } }, orderBy: { until: "desc" } }),
  ]);
  const balance = (kind: string) => player.accounts.find((a) => a.kind === kind)?.balance ?? 0n;
  const owned = (id: string) => player.items.find((i) => i.itemId === id)?.quantity ?? 0;
  return {
    owned,
    now: now.getTime(),
    player,
    cash: balance("CASH"),
    bank: balance("BANK"),
    rank: rankProgress(player.rankPoints),
    jail: jail && { until: jail.until.getTime(), reason: jail.reason },
    readyAt: (action: CooldownAction) => cooldowns.find((c) => c.action === action)?.readyAt.getTime() ?? null,
  };
});
