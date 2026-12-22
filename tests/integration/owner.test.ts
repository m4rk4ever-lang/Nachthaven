import { afterEach, beforeEach, expect, it } from "vitest";
import { commitCrime } from "@/server/crime";
import { db } from "@/server/db";
import { useOwnerTool } from "@/server/owner";
import { balances, clearDatabase, key, ledgerProblems, newPlayer, testCtx } from "./helpers";

beforeEach(clearDatabase);
afterEach(() => void delete process.env.OWNER_TOOLS);

it("owner mode: alleen voor beheerders met de instelling aan, met auditlog", async () => {
  const { ctx } = testCtx();
  const { playerId, userId } = await newPlayer(ctx, "Anna");
  const use = async (tool: string, value = "", role?: string) => {
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    return useOwnerTool(ctx, { playerId, key: key(), user: role ? { ...user, role } : user, tool, value });
  };
  process.env.OWNER_TOOLS = "true";
  await expect(use("money", "100")).rejects.toThrow("geen rechten");
  await expect(use("money", "100", "ADMIN")).rejects.toThrow("geen rechten"); // rol nagemaakt
  await db.user.update({ where: { id: userId }, data: { role: "ADMIN" } });
  await commitCrime(ctx, { playerId, crimeId: "markt", key: key() });
  await use("cooldowns");
  await commitCrime(ctx, { playerId, crimeId: "markt", key: key() });
  await use("clear");
  await use("money", "1.000.000");
  await use("rank", "Godfather");
  await use("items");
  expect((await balances(playerId)).cash).toBe(1_000_000n);
  expect((await db.player.findUniqueOrThrow({ where: { id: playerId } })).rankPoints).toBe(23_000);
  expect(await db.auditLog.count()).toBe(5);
  expect(await ledgerProblems()).toEqual([]);
  delete process.env.OWNER_TOOLS;
  await expect(use("cooldowns")).rejects.toThrow("geen rechten");
});
