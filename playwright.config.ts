import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgresql://nachthaven:nachthaven@localhost:5432/nachthaven_test";

/** Draait tegen de productiebuild: eerst `npm run build`. */
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  forbidOnly: !!process.env.CI,
  use: { baseURL: `http://localhost:${PORT}`, locale: "nl-NL", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobiel", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `tsx tests/e2e/prepare.ts && next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    env: {
      TEST_DATABASE_URL: TEST_DB,
      DATABASE_URL: TEST_DB,
      APP_SECRET: "alleen-voor-tests-alleen-voor-tests",
      APP_URL: `http://localhost:${PORT}`,
      // Elke test heeft een eigen adres, zodat de rate limit op registreren niet meetelt.
      TRUST_PROXY: "true",
      MAIL_OUTBOX_DIR: ".mail/e2e",
    },
  },
});
