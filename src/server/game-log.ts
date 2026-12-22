import { db, type Tx } from "./db";

export type GameLogKind = "CASINO" | "POKER" | "RACE" | "GROEP" | "HANDJEDRUK" | "LOTERIJ" | "SPOT" | "BEURS";
export const logGame = (tx: Tx, kind: GameLogKind, text: string, now: Date) => tx.gameLog.create({ data: { kind, text, createdAt: now } });
export const recentGames = (kinds: GameLogKind[], take = 12) => db.gameLog.findMany({ where: { kind: { in: kinds } }, orderBy: { id: "desc" }, take });
