import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { liveCtx } from "@/server/context";
import { runBotEstate } from "@/server/bot-estate";
import { runBotGroups } from "@/server/bot-groups";
import { runBots } from "@/server/bots";
import { db } from "@/server/db";
import { runDueJobs } from "@/server/jobs";

const INTERVAL_MS = 15_000;
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());

console.log("Worker gestart");
while (!stop.signal.aborted) {
  try {
    const rounds = await runDueJobs(liveCtx);
    await runBots(liveCtx);
    await runBotGroups(liveCtx);
    await runBotEstate(liveCtx);
    if (rounds > 0) console.log(`${new Date().toISOString()} ${rounds} ronde(s) uitgevoerd`);
  } catch (error) {
    // Niets kwijt: de volgende keer haalt de worker de gemiste rondes in.
    console.error(error);
  }
  await sleep(INTERVAL_MS, undefined, { signal: stop.signal }).catch(() => undefined);
}
await db.$disconnect();
