import type { TestProject } from "vitest/node";
import { rebuildDatabase } from "../scripts/rebuild-database";

export default async function setup(project: TestProject) {
  await rebuildDatabase(project.config.env.TEST_DATABASE_URL!);
}
