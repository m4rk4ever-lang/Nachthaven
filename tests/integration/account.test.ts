import { readFile, rm } from "node:fs/promises";
import { beforeEach, expect, it } from "vitest";
import {
  checkLogin,
  createSession,
  findSession,
  register,
  resetPassword,
  sendReset,
  sendVerification,
  verifyEmail,
  type Registration,
} from "@/server/account";
import { db } from "@/server/db";
import { clearDatabase, testCtx } from "./helpers";

const OUTBOX = ".mail/vitest/outbox.jsonl";
const valid: Registration = {
  name: "Anna",
  email: "Anna@Example.test",
  password: "goed-wachtwoord",
  type: "DEALER",
  adult: true,
  referrer: "",
};
const lastToken = async () => {
  const line = (await readFile(OUTBOX, "utf8")).trim().split("\n").at(-1)!;
  return /token=([\w-]+)/.exec(JSON.parse(line).text)![1]!;
};

beforeEach(async () => {
  await clearDatabase();
  await rm(OUTBOX, { force: true });
});

it("registreert met Argon2id en weigert dubbele of ongeldige gegevens", async () => {
  const { ctx } = testCtx();
  const { userId } = await register(ctx, valid);
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  expect(user.email).toBe("anna@example.test");
  expect(user.passwordHash).toMatch(/^\$argon2id\$/);
  await expect(register(ctx, { ...valid, email: "b@example.test", name: "ANNA" })).rejects.toThrow("naam is al bezet");
  await expect(register(ctx, { ...valid, name: "Bram" })).rejects.toThrow("al in gebruik");
  await expect(register(ctx, { ...valid, adult: false })).rejects.toThrow("18 jaar");
  await expect(register(ctx, { ...valid, password: "kort" })).rejects.toThrow("minimaal 10");
  await expect(register(ctx, { ...valid, name: "<b>x</b>" })).rejects.toThrow("alleen letters");
  expect(await db.player.count()).toBe(1);
});

it("logt in en laat sessies verlopen", async () => {
  const { ctx, forward } = testCtx();
  const { userId } = await register(ctx, valid);
  expect(await checkLogin("ANNA@example.test ", valid.password)).toBe(userId);
  await expect(checkLogin(valid.email, "fout-wachtwoord")).rejects.toThrow("klopt niet");
  await expect(checkLogin("niemand@example.test", valid.password)).rejects.toThrow("klopt niet");
  const { token } = await createSession(ctx, userId);
  expect((await findSession(ctx, token))?.player.name).toBe("Anna");
  forward(31 * 86_400);
  expect(await findSession(ctx, token)).toBeNull();
});

it("bevestigt het e-mailadres één keer", async () => {
  const { ctx } = testCtx();
  const { userId } = await register(ctx, valid);
  await sendVerification(ctx, userId);
  const token = await lastToken();
  await expect(resetPassword(ctx, token, "ander-wachtwoord")).rejects.toThrow("verlopen");
  await verifyEmail(ctx, token);
  await expect(verifyEmail(ctx, token)).rejects.toThrow("al gebruikt");
  expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).emailVerifiedAt).not.toBeNull();
});

it("herstelt het wachtwoord, sluit alle sessies en laat de link verlopen", async () => {
  const { ctx, forward } = testCtx();
  const { userId } = await register(ctx, valid);
  const { token: session } = await createSession(ctx, userId);
  await sendReset(ctx, valid.email);
  await resetPassword(ctx, await lastToken(), "nieuw-wachtwoord");
  expect(await findSession(ctx, session)).toBeNull();
  await expect(checkLogin(valid.email, valid.password)).rejects.toThrow();
  expect(await checkLogin(valid.email, "nieuw-wachtwoord")).toBe(userId);
  await sendReset(ctx, valid.email);
  forward(3_601);
  await expect(resetPassword(ctx, await lastToken(), "nog-een-wachtwoord")).rejects.toThrow("verlopen");
});
