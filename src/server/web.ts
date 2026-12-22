import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SECURITY } from "@/config/balance";
import { createSession, deleteSession, findSession } from "./account";
import type { ActionResult } from "./action";
import { liveCtx } from "./context";
import { env } from "./env";
import { GameError } from "./errors";
import { limit } from "./rate-limit";
import { hashAddress } from "./tokens";

const COOKIE = "nachthaven_sessie";

export const currentSession = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? findSession(liveCtx, token) : null;
});

export async function requireSession() {
  return (await currentSession()) ?? redirect("/inloggen");
}

export async function startSession(userId: string) {
  const { token, expiresAt } = await createSession(liveCtx, userId);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    // Samen met de Origin-controle van Next.js op server actions: bescherming tegen CSRF.
    sameSite: "lax",
    secure: env.secureCookies,
    path: "/",
    expires: expiresAt,
    maxAge: SECURITY.sessionDays * 86_400,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await deleteSession(token);
  jar.delete(COOKIE);
}

/**
 * Gehasht adres van de bezoeker. X-Forwarded-For is te vervalsen, dus zonder eigen proxy
 * (TRUST_PROXY) telt iedereen samen als één adres.
 */
export async function visitorKey(): Promise<string> {
  const forwarded = env.trustProxy ? (await headers()).get("x-forwarded-for") : null;
  // Het laatste adres is door onze eigen proxy toegevoegd.
  return hashAddress(forwarded?.split(",").at(-1)?.trim() || "onbekend");
}

/** Vertaalt fouten naar een melding. Onverwachte fouten komen alleen in de serverlog. */
export async function respond(work: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof GameError) return { tone: "slecht", message: error.message };
    console.error(error);
    return { tone: "slecht", message: "Er ging iets mis. Er is niets veranderd. Probeer het opnieuw." };
  }
}

/** Voor alles wat een ingelogde speler doet: sessie, rate limit, nette fouten. */
export async function asPlayer(
  work: (session: Awaited<ReturnType<typeof requireSession>>) => Promise<ActionResult>,
): Promise<ActionResult> {
  const session = await requireSession();
  return respond(async () => {
    await limit(liveCtx, "action", session.player.id);
    return work(session);
  });
}
