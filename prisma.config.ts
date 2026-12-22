import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  // Geen env(): `prisma generate` moet ook zonder database werken (Docker-build).
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
