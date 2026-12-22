function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Omgevingsvariabele ${name} ontbreekt. Zie .env.example.`);
  return value;
}

/** Getters, zodat `next build` zonder geheimen werkt. */
export const env = {
  get databaseUrl() {
    return required("DATABASE_URL");
  },
  /** Alleen voor het hashen van IP-adressen. */
  get appSecret() {
    const secret = required("APP_SECRET");
    if (secret.length < 32) throw new Error("APP_SECRET moet minimaal 32 tekens zijn.");
    return secret;
  },
  get appUrl() {
    return required("APP_URL").replace(/\/$/, "");
  },
  get secureCookies() {
    return env.appUrl.startsWith("https://");
  },
  /** Testhulpmiddelen voor beheerders. Standaard uit; nooit aanzetten op een openbare server. */
  get ownerTools() {
    return process.env.OWNER_TOOLS === "true";
  },
  /** Zet dit alleen aan achter een eigen proxy die X-Forwarded-For zelf invult. */
  get trustProxy() {
    return process.env.TRUST_PROXY === "true";
  },
};
