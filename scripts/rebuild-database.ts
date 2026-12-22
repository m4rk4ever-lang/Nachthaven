import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

/**
 * Maakt een WEGWERPDATABASE leeg en bouwt hem opnieuw op uit de migraties.
 * Weigert elke database waarvan de naam niet op _test of _sim eindigt.
 * Voor echte databases gebruik je `npm run db:migrate`.
 */
export async function rebuildDatabase(url: string): Promise<void> {
  const name = new URL(url).pathname.slice(1);
  if (!/_(test|sim)$/.test(name)) throw new Error(`Weiger om database "${name}" te legen`);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS "public" CASCADE; CREATE SCHEMA "public";');
    const root = path.resolve("prisma/migrations");
    const folders = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
    for (const folder of folders.sort()) {
      await client.query(await readFile(path.join(root, folder, "migration.sql"), "utf8"));
    }
  } finally {
    await client.end();
  }
}
