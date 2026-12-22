import { formatMoney } from "@/game/format";
import { parseAmount } from "@/game/money";
import { runPlayerAction, type ActionResult } from "./action";
import type { Ctx } from "./context";
import { db } from "./db";
import { GameError } from "./errors";
import { post } from "./ledger";
import { assertFree } from "./timers";

function amountOrThrow(input: string): bigint {
  const amount = parseAmount(input);
  if (amount === null) throw new GameError("Vul een heel bedrag in, hoger dan nul.");
  return amount;
}

type MoveInput = { playerId: string; amount: string; key: string };

export async function moveBetweenOwnAccounts(
  ctx: Ctx,
  direction: "deposit" | "withdraw",
  { playerId, amount: raw, key }: MoveInput,
): Promise<ActionResult> {
  const amount = amountOrThrow(raw);
  const deposit = direction === "deposit";
  return runPlayerAction(ctx, { playerId, key, action: direction }, async (tx, _player, now) => {
    await assertFree(tx, playerId, now);
    await post(tx, now, deposit ? "STORTING" : "OPNAME", [
      { account: { playerId, kind: deposit ? "CASH" : "BANK" }, amount: -amount },
      { account: { playerId, kind: deposit ? "BANK" : "CASH" }, amount },
    ]);
    return { tone: "goed", message: `${formatMoney(amount)} ${deposit ? "gestort" : "opgenomen"}.` };
  });
}

/** Van bank naar bank. */
export async function transferToPlayer(
  ctx: Ctx,
  { playerId, amount: raw, key, recipient }: MoveInput & { recipient: string },
): Promise<ActionResult> {
  const amount = amountOrThrow(raw);
  const target = await db.player.findUnique({ where: { nameKey: recipient.trim().toLowerCase() } });
  if (!target) throw new GameError("Deze speler bestaat niet.");
  if (target.id === playerId) throw new GameError("Je kunt niet naar jezelf overmaken.");

  return runPlayerAction(
    ctx,
    { playerId, others: [target.id], key, action: "transfer" },
    async (tx, player, now) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: player.userId } });
      if (!user.emailVerifiedAt) throw new GameError("Bevestig eerst je e-mailadres. Daarna kun je overmaken.");
      await assertFree(tx, playerId, now);
      await post(
        tx,
        now,
        "OVERBOEKING",
        [
          { account: { playerId, kind: "BANK" }, amount: -amount },
          { account: { playerId: target.id, kind: "BANK" }, amount },
        ],
        `${player.name} naar ${target.name}`,
      );
      return { tone: "goed", message: `${formatMoney(amount)} overgemaakt naar ${target.name}.` };
    },
  );
}
