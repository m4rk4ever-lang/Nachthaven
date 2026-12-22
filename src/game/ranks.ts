import { RANKS } from "@/config/balance";

export function rankIndex(points: number): number {
  let index = 0;
  for (let i = 0; i < RANKS.length; i++) if (points >= RANKS[i]!.points) index = i;
  return index;
}

export interface RankProgress {
  index: number;
  name: string;
  next: string | null;
  /** 0 tot en met 100, naar beneden afgerond. */
  percent: number;
}

export function rankProgress(points: number): RankProgress {
  const index = rankIndex(points);
  const current = RANKS[index]!;
  const next = RANKS[index + 1];
  return {
    index,
    name: current.name,
    next: next?.name ?? null,
    percent: next ? Math.floor(((points - current.points) * 100) / (next.points - current.points)) : 100,
  };
}
