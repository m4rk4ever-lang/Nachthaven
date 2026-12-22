import { hash, verify } from "@node-rs/argon2";
import { z } from "zod";
import { PROFILE, PROTECTION, SECURITY, START } from "@/config/balance";
import { SITE } from "@/config/site";
import { Prisma, type EmailTokenKind } from "@/generated/prisma/client";
import type { Ctx } from "./context";
import { db } from "./db";
import { env } from "./env";
import { GameError } from "./errors";
import { post, prepareSystemAccounts } from "./ledger";
import { sendMail } from "./mail";
import { hashToken, newToken } from "./tokens";

/** Argon2id (standaard van de bibliotheek), met de minimumwaarden van OWASP. */
const ARGON = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };
const hours = (n: number) => n * 3_600_000;

const password = z
  .string()
  .min(SECURITY.passwordMin, `Gebruik minimaal ${SECURITY.passwordMin} tekens voor je wachtwoord.`)
  .max(SECURITY.passwordMax, `Gebruik maximaal ${SECURITY.passwordMax} tekens voor je wachtwoord.`);

const registration = z.object({
  name: z
    .string()
    .trim()
    .min(PROFILE.nameMin, `Je naam heeft minimaal ${PROFILE.nameMin} tekens.`)
    .max(PROFILE.nameMax, `Je naam heeft maximaal ${PROFILE.nameMax} tekens.`)
    .regex(/^[A-Za-z0-9_-]+$/, "Gebruik in je naam alleen letters, cijfers, - en _."),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Vul een geldig e-mailadres in.")),
  password,
  type: z.enum(["POLICE", "DEALER", "SCIENTIST"], "Kies een type."),
  adult: z.literal(true, `Je moet ${SITE.minimumAge} jaar of ouder zijn.`),
  referrer: z.string().trim().toLowerCase().max(PROFILE.nameMax).default(""),
});
export type Registration = z.input<typeof registration>;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new GameError(result.error.issues[0]?.message ?? "Controleer je gegevens.");
  return result.data;
}

export async function register(ctx: Ctx, input: unknown): Promise<{ userId: string; playerId: string }> {
  const data = parse(registration, input);
  return createPlayer(ctx, { ...data, passwordHash: await hash(data.password, ARGON) });
}

/** Los van `register`, zodat seed en simulatie niet per speler een wachtwoord hoeven te hashen. */
export async function createPlayer(
  ctx: Ctx,
  data: { name: string; email: string; passwordHash: string; type: "POLICE" | "DEALER" | "SCIENTIST"; referrer: string; isBot?: boolean },
): Promise<{ userId: string; playerId: string }> {
  await prepareSystemAccounts();
  const now = ctx.now();
  try {
    return await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: data.email, passwordHash: data.passwordHash, adultConfirmedAt: now, createdAt: now },
      });
      const player = await tx.player.create({
        data: {
          userId: user.id,
          name: data.name,
          nameKey: data.name.toLowerCase(),
          type: data.type,
          isBot: data.isBot ?? false,
          health: START.health,
          country: START.country,
          // Bots spelen meteen volop mee.
          newcomerUntil: data.isBot ? null : new Date(now.getTime() + hours(PROTECTION.newcomerHours)),
          createdAt: now,
          accounts: { create: [{ kind: "CASH" }, { kind: "BANK" }] },
        },
      });
      await post(tx, now, "STARTGELD", [
        { account: { system: "BRON_START" }, amount: -START.cash },
        { account: { playerId: player.id, kind: "CASH" }, amount: START.cash },
      ]);
      const referrer = data.referrer ? await tx.player.findUnique({ where: { nameKey: data.referrer } }) : null;
      if (referrer) {
        await tx.referral.create({ data: { referrerId: referrer.id, referredId: player.id, createdAt: now } });
      }
      return { userId: user.id, playerId: player.id };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const taken = await db.player.findUnique({ where: { nameKey: data.name.toLowerCase() } });
      throw new GameError(taken ? "Deze naam is al bezet." : "Dit e-mailadres is al in gebruik.");
    }
    throw error;
  }
}

let dummyHash: Promise<string> | undefined;

/** Geeft het id van de gebruiker, of een fout zonder te verraden wat er niet klopt. */
export async function checkLogin(email: string, plain: string): Promise<string> {
  const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  // Ook zonder account een hash controleren: zo verraadt de reactietijd niets.
  const stored = user?.passwordHash ?? (await (dummyHash ??= hash(newToken(), ARGON)));
  const valid = plain.length <= SECURITY.passwordMax && (await verify(stored, plain));
  if (!user || !valid) throw new GameError("E-mailadres of wachtwoord klopt niet.");
  return user.id;
}

export async function createSession(ctx: Ctx, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const now = ctx.now();
  const expiresAt = new Date(now.getTime() + hours(24 * SECURITY.sessionDays));
  await db.session.create({ data: { tokenHash: hashToken(token), userId, createdAt: now, expiresAt } });
  return { token, expiresAt };
}

export async function findSession(ctx: Ctx, token: string) {
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { player: true } } },
  });
  if (!session || session.expiresAt <= ctx.now() || !session.user.player) return null;
  const { player, passwordHash: _, ...user } = session.user;
  return { user, player };
}

export const deleteSession = (token: string) => db.session.deleteMany({ where: { tokenHash: hashToken(token) } });

async function issueToken(ctx: Ctx, userId: string, kind: EmailTokenKind, lifetimeMs: number) {
  const token = newToken();
  // Een nieuwe link maakt oude links ongeldig.
  await db.$transaction([
    db.emailToken.deleteMany({ where: { userId, kind } }),
    db.emailToken.create({
      data: { tokenHash: hashToken(token), userId, kind, expiresAt: new Date(ctx.now().getTime() + lifetimeMs) },
    }),
  ]);
  return token;
}

export async function sendVerification(ctx: Ctx, userId: string): Promise<void> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.emailVerifiedAt) return;
  const token = await issueToken(ctx, userId, "VERIFY", hours(SECURITY.verifyTokenHours));
  await sendMail({
    to: user.email,
    subject: `Bevestig je e-mailadres voor ${SITE.name}`,
    text: `Open deze link om je e-mailadres te bevestigen:\n${env.appUrl}/verifieren?token=${token}\n\nDe link werkt ${SECURITY.verifyTokenHours} uur. Heb je geen account gemaakt? Dan hoef je niets te doen.`,
  });
}

export async function sendReset(ctx: Ctx, email: string): Promise<void> {
  const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user) return;
  const token = await issueToken(ctx, user.id, "RESET", SECURITY.resetTokenMinutes * 60_000);
  await sendMail({
    to: user.email,
    subject: `Nieuw wachtwoord voor ${SITE.name}`,
    text: `Open deze link om een nieuw wachtwoord te kiezen:\n${env.appUrl}/wachtwoord-herstellen?token=${token}\n\nDe link werkt ${SECURITY.resetTokenMinutes} minuten. Heb je dit niet aangevraagd? Dan hoef je niets te doen.`,
  });
}

/** Markeert het token als gebruikt en voert `work` uit in dezelfde transactie. */
async function consumeToken(
  ctx: Ctx,
  token: string,
  kind: EmailTokenKind,
  work: (tx: Prisma.TransactionClient, userId: string, now: Date) => Promise<void>,
): Promise<void> {
  const now = ctx.now();
  const tokenHash = hashToken(token);
  await db.$transaction(async (tx) => {
    const { count } = await tx.emailToken.updateMany({
      where: { tokenHash, kind, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (count === 0) throw new GameError("Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.");
    const { userId } = await tx.emailToken.findUniqueOrThrow({ where: { tokenHash } });
    await work(tx, userId, now);
  });
}

export const verifyEmail = (ctx: Ctx, token: string) =>
  consumeToken(ctx, token, "VERIFY", async (tx, id, now) => {
    await tx.user.update({ where: { id }, data: { emailVerifiedAt: now } });
  });

export async function resetPassword(ctx: Ctx, token: string, plain: string): Promise<void> {
  const passwordHash = await hash(parse(password, plain), ARGON);
  await consumeToken(ctx, token, "RESET", async (tx, id, now) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id } });
    // Wie de link opent, bezit het e-mailadres. Alle sessies vervallen.
    await tx.user.update({ where: { id }, data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? now } });
    await tx.session.deleteMany({ where: { userId: id } });
  });
}
