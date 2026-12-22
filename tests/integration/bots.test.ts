import { beforeEach, expect, it } from "vitest";
import { BOTS } from "@/config/balance";
import { runBots } from "@/server/bots";
import { db } from "@/server/db";
import { requestFriend } from "@/server/social";
import { clearDatabase, ledgerProblems, newPlayer, testCtx } from "./helpers";

beforeEach(clearDatabase);

it("bots spelen volgens de regels, bestaan één keer en accepteren vrienden", async () => {
  const { ctx, forward } = testCtx("win");
  const count = BOTS.names.length;
  await runBots(ctx);
  await runBots(ctx); // binnen de wachttijd: geen tweede misdaad
  expect(await db.player.count({ where: { isBot: true } })).toBe(count);
  const crimes = { where: { crimeId: "markt" } };
  expect(await db.crimeAttempt.count(crimes)).toBe(count);

  const { playerId } = await newPlayer(ctx, "Mens");
  await requestFriend(ctx, playerId, BOTS.names[0]);
  forward(90);
  await runBots(ctx);
  expect(await db.crimeAttempt.count(crimes)).toBe(count * 2);
  expect(await db.crimeAttempt.count({ where: { playerId } })).toBe(0);
  expect((await db.friendship.findFirstOrThrow()).status).toBe("ACCEPTED");
  expect(await ledgerProblems()).toEqual([]);
});
