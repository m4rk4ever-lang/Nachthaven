import { findCrime, rollCrime, type CrimeKind } from "@/game/crime";
import { findMaterial } from "@/game/estate";
import { formatDuration, formatMoney } from "@/game/format";
import { rankProgress } from "@/game/ranks";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { GameError } from "./errors";
import { changeItem } from "./items";
import { post } from "./ledger";
import { assertFree, useCooldown } from "./timers";

export async function commitCrime(
  ctx: Ctx,
  input: { playerId: string; crimeId: string; key: string; kind?: CrimeKind },
): Promise<ActionResult> {
  const { playerId, crimeId, key, kind = "crime" } = input;
  const crime = findCrime(crimeId, kind);
  if (!crime) throw new GameError(kind === "crime" ? "Kies een misdaad." : "Kies een doelwit.");

  return runPlayerAction(ctx, { playerId, key, action: kind }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    await useCooldown(tx, playerId, kind, now);

    const id = { playerId_crimeId: { playerId, crimeId } };
    const stat = (await tx.crimeStat.findUnique({ where: id })) ?? { attempts: 0, successes: 0 };
    const outcome = rollCrime(crime, stat, ctx.rng);
    const won = outcome.success ? 1 : 0;

    await tx.crimeStat.upsert({
      where: id,
      create: { playerId, crimeId, attempts: 1, successes: won },
      update: { attempts: { increment: 1 }, successes: { increment: won } },
    });
    await tx.crimeAttempt.create({
      data: {
        playerId,
        crimeId,
        chanceBp: outcome.chanceBp,
        success: outcome.success,
        reward: outcome.reward,
        rankPoints: outcome.rankPoints,
        jailed: outcome.jailSeconds > 0,
        createdAt: now,
      },
    });

    if (outcome.success) {
      await post(
        tx,
        now,
        kind === "crime" ? "MISDAAD" : "GIJZELING",
        [
          { account: { system: kind === "crime" ? "BRON_MISDAAD" : "BRON_GIJZELING" }, amount: -outcome.reward },
          { account: { playerId, kind: "CASH" }, amount: outcome.reward },
        ],
        crime.name,
      );
      const points = player.rankPoints + outcome.rankPoints;
      await tx.player.update({ where: { id: playerId }, data: { rankPoints: points } });
      const before = rankProgress(player.rankPoints);
      const after = rankProgress(points);
      const promoted = after.index > before.index ? ` Je bent nu ${after.name}.` : "";
      const found = findMaterial(ctx.rng);
      if (found) await changeItem(tx, playerId, found.id, 1);
      const extra = found ? ` Je vindt ook: ${found.name.toLowerCase()}.` : "";
      return { tone: "goed", message: `Gelukt. Je pakt ${formatMoney(outcome.reward)} contant.${extra}${promoted}` };
    }

    if (outcome.jailSeconds > 0) {
      const until = new Date(now.getTime() + outcome.jailSeconds * 1_000);
      await tx.jailStay.create({ data: { playerId, reason: crime.name, startedAt: now, until } });
      return {
        tone: "slecht",
        message: `Mislukt en gepakt. Je zit ${formatDuration(outcome.jailSeconds)} in de gevangenis.`,
      };
    }
    return { tone: "neutraal", message: "Mislukt, maar je komt weg. Je kans is wel iets gegroeid." };
  });
}
