import { rm } from "node:fs/promises";
import { rebuildDatabase } from "../../scripts/rebuild-database";

await rm(".mail/e2e", { recursive: true, force: true });
await rebuildDatabase(process.env.TEST_DATABASE_URL!);
