/**
 * Rondes die nog moeten lopen: alles na de laatste ronde, tot en met nu.
 * Zonder laatste ronde begint de telling bij de huidige ronde.
 */
export function dueRounds(last: Date | null, now: Date, intervalSeconds: number, limit = 1_000): Date[] {
  const step = intervalSeconds * 1_000;
  const current = Math.floor(now.getTime() / step) * step;
  const first = last ? last.getTime() + step : current;
  const rounds: Date[] = [];
  for (let at = first; at <= current && rounds.length < limit; at += step) rounds.push(new Date(at));
  return rounds;
}
