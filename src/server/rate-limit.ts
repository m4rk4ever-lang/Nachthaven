import { RATE_LIMITS, type RateLimitName } from "@/config/balance";
import type { Ctx } from "./context";
import { db } from "./db";
import { GameError } from "./errors";

/** Telt in één SQL-opdracht, dus ook veilig bij gelijktijdige verzoeken. */
export async function limit(ctx: Ctx, name: RateLimitName, subject: string): Promise<void> {
  const { max, seconds } = RATE_LIMITS[name];
  const now = ctx.now();
  const expired = new Date(now.getTime() - seconds * 1_000);
  const [row] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "windowStart", "count") VALUES (${`${name}:${subject}`}, ${now}, 1)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."windowStart" <= ${expired} THEN 1 ELSE "RateLimit"."count" + 1 END,
      "windowStart" = CASE WHEN "RateLimit"."windowStart" <= ${expired} THEN ${now} ELSE "RateLimit"."windowStart" END
    RETURNING "count"`;
  if (row && row.count > max) throw new GameError("Te veel pogingen. Probeer het later opnieuw.");
}
