import { type Player, Prisma } from "@/generated/prisma/client";
import type { Ctx } from "./context";
import { db, type Tx } from "./db";
import { GameError } from "./errors";
import { prepareSystemAccounts } from "./ledger";

/** Resultaat van een actie. Alleen JSON-waarden, want het wordt bewaard voor herhaalde verzoeken. */
export type ActionResult = {
  message: string;
  tone: "goed" | "slecht" | "neutraal";
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Lockt spelers altijd op volgorde van id. Dat voorkomt deadlocks. */
export async function lockPlayers(tx: Tx, ids: string[]): Promise<Map<string, Player>> {
  const unique = [...new Set(ids)];
  await tx.$queryRaw`SELECT "id" FROM "Player" WHERE "id" = ANY(${unique}::uuid[]) ORDER BY "id" FOR UPDATE`;
  const players = await tx.player.findMany({ where: { id: { in: unique } } });
  if (players.length !== unique.length) throw new GameError("Deze speler bestaat niet.");
  return new Map(players.map((p) => [p.id, p]));
}

interface PlayerAction {
  playerId: string;
  /** Andere spelers die deze actie wijzigt. */
  others?: string[];
  /** Unieke sleutel uit het formulier. Dezelfde sleutel levert nooit twee keer iets op. */
  key: string;
  action: string;
}

/**
 * Elke spelersactie loopt hierdoor: één transactie, spelers gelockt, één keer uitgevoerd.
 * Een tweede verzoek met dezelfde sleutel wacht op de lock en krijgt het eerste resultaat terug.
 */
export async function runPlayerAction(
  ctx: Ctx,
  { playerId, others = [], key, action }: PlayerAction,
  work: (tx: Tx, player: Player, now: Date, players: Map<string, Player>) => Promise<ActionResult>,
): Promise<ActionResult> {
  if (!UUID.test(key)) throw new GameError("Ongeldig verzoek. Ververs de pagina.");
  await prepareSystemAccounts();
  return db.$transaction(async (tx) => {
    const players = await lockPlayers(tx, [playerId, ...others]);
    const earlier = await tx.actionRequest.findUnique({ where: { playerId_key: { playerId, key } } });
    if (earlier) {
      if (earlier.action !== action) throw new GameError("Ongeldig verzoek. Ververs de pagina.");
      return earlier.result as unknown as ActionResult;
    }
    // Pas na de lock: anders kan een wachtend verzoek met een oude tijd rekenen.
    const now = ctx.now();
    const result = await work(tx, players.get(playerId)!, now, players);
    await tx.actionRequest.create({
      data: { playerId, key, action, result: result as unknown as Prisma.InputJsonObject, createdAt: now },
    });
    return result;
  });
}
