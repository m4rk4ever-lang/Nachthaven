import path from "node:path";
import { defineConfig } from "vitest/config";

const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgresql://nachthaven:nachthaven@localhost:5432/nachthaven_test";

export default defineConfig({
  resolve: { alias: { "@": path.resolve("src") } },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Integratietests delen één database.
    fileParallelism: false,
    testTimeout: 30_000,
    env: {
      TEST_DATABASE_URL: TEST_DB,
      DATABASE_URL: TEST_DB,
      DATABASE_POOL: "20",
      APP_SECRET: "alleen-voor-tests-alleen-voor-tests",
      APP_URL: "http://localhost:3000",
      MAIL_OUTBOX_DIR: ".mail/vitest",
    },
  },
});
