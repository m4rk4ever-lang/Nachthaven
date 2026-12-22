import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";
import { env } from "./env";

const store = globalThis as unknown as { nachthavenDb?: PrismaClient };

function createClient() {
  const max = Number(process.env.DATABASE_POOL ?? 10);
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.databaseUrl, max }),
    transactionOptions: { maxWait: 10_000, timeout: 15_000 },
  });
}

/** Lui aangemaakt, zodat importeren zonder database kan. */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = (store.nachthavenDb ??= createClient());
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export type Tx = Prisma.TransactionClient;
