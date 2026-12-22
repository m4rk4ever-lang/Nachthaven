import { COOLDOWNS, GUARDS, HOMES, PROTECTION } from "@/config/balance";
import { healPrice, homeOf, protectionSeconds } from "@/game/combat";
import { formatDuration, formatMoney } from "@/game/format";
import { runPlayerAction, type ActionResult } from "./action";
import { findTarget } from "./combat";
import type { Ctx } from "./context";
import type { Tx } from "./db";
import { spotCount } from "./estate";
import { GameError } from "./errors";
import { post, type SystemAccount } from "./ledger";
import { assertFree, assertNotHidden, useCooldown } from "./timers";

type Input = { playerId: string; key: string };
const pay = (tx: Tx, now: Date, playerId: string, reason: string, to: SystemAccount, amount: bigint, memo = "") =>
  post(tx, now, reason, [{ account: { playerId, kind: "CASH" }, amount: -amount }, { account: { system: to }, amount }], memo);

export async function heal(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "heal" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    const cost = healPrice(player.health);
    if (cost === 0n) throw new GameError("Je bent al helemaal gezond.");
    await pay(tx, now, playerId, "ZIEKENHUIS", "PUT_ZIEKENHUIS", cost);
    await tx.player.update({ where: { id: playerId }, data: { health: 100 } });
    return { tone: "goed", message: `Je bent weer 100% gezond. Dat kost ${formatMoney(cost)}.` };
  });
}

export async function buyProtection(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "protection" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    if (player.protectedUntil && player.protectedUntil > now) throw new GameError("Je hebt al bescherming.");
    const seconds = protectionSeconds(await spotCount(tx, playerId));
    await pay(tx, now, playerId, "BESCHERMING", "PUT_BESCHERMING", PROTECTION.price);
    await tx.player.update({ where: { id: playerId }, data: { protectedUntil: new Date(now.getTime() + seconds * 1_000) } });
    return { tone: "goed", message: `Je bent ${formatDuration(seconds)} beschermd tegen Attack.` };
  });
}

export async function hide(ctx: Ctx, { playerId, key, hours: raw }: Input & { hours: string }): Promise<ActionResult> {
  const hours = PROTECTION.hideHours.find((h) => String(h) === raw);
  if (!hours) throw new GameError("Kies hoe lang je wilt onderduiken.");
  return runPlayerAction(ctx, { playerId, key, action: "hide" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    assertNotHidden(player, now);
    await useCooldown(tx, playerId, "hide", now, hours * 3_600 + COOLDOWNS.hide.seconds);
    await pay(tx, now, playerId, "ONDERDUIKEN", "PUT_BESCHERMING", PROTECTION.hidePricePerHour * BigInt(hours));
    await tx.player.update({ where: { id: playerId }, data: { hiddenUntil: new Date(now.getTime() + hours * 3_600_000) } });
    return { tone: "goed", message: `Je bent ${hours} uur ondergedoken. Niemand kan je aanvallen of neerschieten.` };
  });
}

export async function comeOut(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "comeOut" }, async (tx, player, now) => {
    if (!player.hiddenUntil || player.hiddenUntil <= now) throw new GameError("Je bent niet ondergedoken.");
    await tx.player.update({ where: { id: playerId }, data: { hiddenUntil: null } });
    return { tone: "neutraal", message: "Je bent weer tevoorschijn gekomen." };
  });
}

export async function buyHome(ctx: Ctx, { playerId, key, homeId }: Input & { homeId: string }): Promise<ActionResult> {
  const home = HOMES.find((h) => h.id === homeId);
  if (!home) throw new GameError("Deze woning bestaat niet.");
  return runPlayerAction(ctx, { playerId, key, action: "home" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    if (home.factorBp <= homeOf(player.home).factorBp) throw new GameError("Je woont al even veilig of veiliger.");
    await pay(tx, now, playerId, "WONING", "PUT_WONING", home.price, home.name);
    await tx.player.update({ where: { id: playerId }, data: { home: home.id } });
    return { tone: "goed", message: `Je woont nu hier: ${home.name}.` };
  });
}

export async function hireGuard(ctx: Ctx, { playerId, key }: Input): Promise<ActionResult> {
  return runPlayerAction(ctx, { playerId, key, action: "guard" }, async (tx, player, now) => {
    await assertFree(tx, playerId, now);
    if (player.guards >= GUARDS.max) throw new GameError(`Je hebt al ${GUARDS.max} lijfwachten.`);
    await pay(tx, now, playerId, "LIJFWACHT", "PUT_BESCHERMING", GUARDS.price);
    await tx.player.update({ where: { id: playerId }, data: { guards: { increment: 1 } } });
    return { tone: "goed", message: `Je hebt nu ${player.guards + 1} ${player.guards === 0 ? "lijfwacht" : "lijfwachten"}.` };
  });
}

export async function setHeir(ctx: Ctx, { playerId, key, name }: Input & { name: string }): Promise<ActionResult> {
  const heir = name.trim() ? await findTarget(name, playerId) : null;
  return runPlayerAction(ctx, { playerId, key, action: "heir" }, async (tx) => {
    await tx.player.update({ where: { id: playerId }, data: { heirId: heir?.id ?? null } });
    return { tone: "goed", message: heir ? `${heir.name} staat in je testament.` : "Je testament is leeg." };
  });
}
