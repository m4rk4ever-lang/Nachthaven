/** Proefspelers voor lokaal gebruik. Veilig om vaker te draaien. */
import "dotenv/config";
import { hash } from "@node-rs/argon2";
import { createPlayer } from "@/server/account";
import { moveBetweenOwnAccounts } from "@/server/bank";
import { liveCtx } from "@/server/context";
import { db } from "@/server/db";
import { randomUUID } from "node:crypto";

if (process.env.NODE_ENV === "production" && process.env.ALLOW_SEED !== "true") {
  throw new Error("Seeden in productie is uitgeschakeld.");
}

const PASSWORD = "nachthaven-demo";
const passwordHash = await hash(PASSWORD);
const demo = [
  { name: "Demo", type: "DEALER", role: "PLAYER", rankPoints: 0 },
  { name: "DemoSoldier", type: "POLICE", role: "PLAYER", rankPoints: 2_100 },
  { name: "DemoAdmin", type: "SCIENTIST", role: "ADMIN", rankPoints: 0 },
] as const;

for (const { name, type, role, rankPoints } of demo) {
  if (await db.player.findUnique({ where: { nameKey: name.toLowerCase() } })) continue;
  const email = `${name.toLowerCase()}@example.test`;
  const { userId, playerId } = await createPlayer(liveCtx, { name, email, passwordHash, type, referrer: "" });
  await db.user.update({ where: { id: userId }, data: { role, emailVerifiedAt: new Date() } });
  await db.player.update({ where: { id: playerId }, data: { rankPoints } });
  await moveBetweenOwnAccounts(liveCtx, "deposit", { playerId, amount: "200", key: randomUUID() });
  console.log(`${email}  wachtwoord: ${PASSWORD}`);
}
await db.$disconnect();
