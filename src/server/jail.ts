import { CRIME, JAIL } from "@/config/balance";
import { formatDuration, formatMoney } from "@/game/format";
import { breakoutChanceBp, breakoutExperience, buyoutPrice } from "@/game/jail";
import { between, chance } from "@/game/random";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { GameError } from "./errors";
import { post } from "./ledger";
import { assertFree } from "./timers";

/** Uitbreken of uitkopen. Alleen voor een ander, en alleen als je zelf vrij bent. */
export async function helpPrisoner(
  ctx: Ctx,
  { playerId, key, targetId, how }: { playerId: string; key: string; targetId: string; how: "breakout" | "buyout" },
): Promise<ActionResult> {
  if (!/^[0-9a-f-]{36}$/i.test(targetId) || targetId === playerId) throw new GameError("Kies een andere speler.");
  return runPlayerAction(ctx, { playerId, others: [targetId], key, action: how }, async (tx, player, now, players) => {
    await assertFree(tx, playerId, now);
    const target = players.get(targetId)!;
    const stay = await tx.jailStay.findFirst({ where: { playerId: targetId, until: { gt: now } }, orderBy: { until: "desc" } });
    if (!stay) throw new GameError(`${target.name} is al vrij.`);
    const release = () => tx.jailStay.updateMany({ where: { playerId: targetId, until: { gt: now } }, data: { until: now } });

    if (how === "buyout") {
      const price = buyoutPrice((stay.until.getTime() - now.getTime()) / 1_000);
      await post(tx, now, "UITGEKOCHT", [
        { account: { playerId, kind: "CASH" }, amount: -price },
        { account: { system: "PUT_BORG" }, amount: price },
      ], target.name);
      await release();
      return { tone: "goed", message: `Je koopt ${target.name} vrij voor ${formatMoney(price)}.` };
    }

    const exp = breakoutExperience(player.breakoutBp, player.breakoutAt?.getTime() ?? null, now.getTime());
    const success = chance(ctx.rng, breakoutChanceBp(exp));
    await tx.player.update({
      where: { id: playerId },
      data: {
        breakoutBp: exp + (success ? JAIL.gainPerSuccessBp : JAIL.gainPerFailureBp),
        breakoutAt: now,
        rankPoints: { increment: success ? JAIL.rankPoints : 0 },
      },
    });
    if (success) {
      await release();
      return { tone: "goed", message: `Gelukt. ${target.name} is vrij.` };
    }
    const seconds = between(ctx.rng, CRIME.jailSeconds.min, CRIME.jailSeconds.max);
    await tx.jailStay.create({ data: { playerId, reason: "Uitbraak", startedAt: now, until: new Date(now.getTime() + seconds * 1_000) } });
    return { tone: "slecht", message: `Mislukt. Je zit nu zelf ${formatDuration(seconds)} vast.` };
  });
}
