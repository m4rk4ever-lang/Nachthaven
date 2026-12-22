import { COUNTRIES, PLANES, RANKS, TOOLS } from "@/config/balance";
import { formatMoney } from "@/game/format";
import { parseAmount } from "@/game/money";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { env } from "./env";
import { GameError } from "./errors";
import { changeItem, ownedItems } from "./items";
import { post } from "./ledger";

type OwnerUser = { id: string; role: string };
/** Alleen beheerders, en alleen als OWNER_TOOLS aanstaat. */
export const ownerAllowed = (user: OwnerUser) => user.role === "ADMIN" && env.ownerTools;

/** Testhulpmiddelen op je eigen speler. Elk gebruik komt in de auditlog. */
export async function useOwnerTool(
  ctx: Ctx,
  { playerId, key, user, tool, value }: { playerId: string; key: string; user: OwnerUser; tool: string; value: string },
): Promise<ActionResult> {
  if (!ownerAllowed(user)) throw new GameError("Je hebt hier geen rechten voor.");
  return runPlayerAction(ctx, { playerId, key, action: `owner:${tool}` }, async (tx, player, now) => {
    // De rol opnieuw controleren: die kan sinds het openen van de pagina zijn ingetrokken.
    const current = await tx.user.findUniqueOrThrow({ where: { id: player.userId } });
    if (current.id !== user.id || !ownerAllowed(current)) throw new GameError("Je hebt hier geen rechten voor.");
    await tx.auditLog.create({ data: { actorId: user.id, action: `owner:${tool}`, target: player.name, details: { value }, createdAt: now } });
    const done = (message: string): ActionResult => ({ tone: "goed", message });

    switch (tool) {
      case "cooldowns":
        await tx.cooldown.deleteMany({ where: { playerId } });
        await tx.jailStay.updateMany({ where: { playerId, until: { gt: now } }, data: { until: now } });
        return done("Alle wachttijden zijn gewist en je bent vrij.");
      case "money":
      case "clear": {
        const account = await tx.account.findUniqueOrThrow({ where: { playerId_kind: { playerId, kind: "CASH" } } });
        const amount = tool === "money" ? parseAmount(value) : account.balance;
        if (!amount) throw new GameError(tool === "money" ? "Vul een heel bedrag in, hoger dan nul." : "Je hebt geen contant geld.");
        const signed = tool === "money" ? amount : -amount;
        await post(tx, now, "OWNER", [
          { account: { system: tool === "money" ? "BRON_OWNER" : "PUT_OWNER" }, amount: -signed },
          { account: { playerId, kind: "CASH" }, amount: signed },
        ]);
        return done(tool === "money" ? `${formatMoney(amount)} contant erbij.` : "Je contante geld staat op nul.");
      }
      case "rank": {
        const rank = RANKS.find((r) => r.name === value);
        if (!rank) throw new GameError("Kies een rang.");
        await tx.player.update({ where: { id: playerId }, data: { rankPoints: rank.points } });
        return done(`Je bent nu ${rank.name}.`);
      }
      case "country":
        if (!(COUNTRIES as readonly string[]).includes(value)) throw new GameError("Kies een land.");
        await tx.player.update({ where: { id: playerId }, data: { country: value } });
        return done(`Je bent nu in ${value}.`);
      case "items": {
        const owned = await ownedItems(tx, playerId);
        for (const { id } of [...TOOLS, ...PLANES]) if (owned(id) === 0) await changeItem(tx, playerId, id, 1);
        return done("Je hebt al het gereedschap en alle vliegtuigen.");
      }
      case "health":
        await tx.player.update({ where: { id: playerId }, data: { health: 100 } });
        return done("Je bent 100% gezond.");
      case "bullets":
        await tx.player.update({ where: { id: playerId }, data: { bullets: { increment: 10_000 } } });
        return done("10.000 kogels erbij.");
      case "power":
        await tx.player.update({ where: { id: playerId }, data: { power: { increment: 5_000 } } });
        return done("5.000 power erbij.");
      case "family": {
        const member = await tx.familyMember.findUnique({ where: { playerId } });
        if (!member) throw new GameError("Je zit niet in een familie.");
        await post(tx, now, "OWNER", [
          { account: { system: "BRON_OWNER" }, amount: -5_000_000n },
          { account: { familyId: member.familyId }, amount: 5_000_000n },
        ]);
        return done("$5.000.000 op de familiebank.");
      }
      case "vulnerable":
        await tx.player.update({ where: { id: playerId }, data: { newcomerUntil: null, protectedUntil: null, hiddenUntil: null } });
        return done("Al je bescherming is weg.");
      default:
        throw new GameError("Onbekend hulpmiddel.");
    }
  });
}
