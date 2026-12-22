import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "goed-wachtwoord";
const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}`;
const status = (page: Page) => page.getByLabel("Status", { exact: true });
const mailLink = async (name: string, path: string) => {
  let link = "";
  await expect(async () => {
    const mails = (await readFile(".mail/e2e/outbox.jsonl", "utf8")).trim().split("\n").map((l) => JSON.parse(l));
    const mail = mails.findLast((m) => m.to === `${name}@example.test` && m.text.includes(path));
    link = /http:\S+/.exec(mail.text)![0];
  }).toPass({ timeout: 5_000 });
  return link;
};

async function register(page: Page, name: string, query = "") {
  const part = () => Math.floor(Math.random() * 250) + 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${part()}.${part()}.${part()}` });
  await page.goto(`/registreren${query}`);
  await page.getByLabel("Spelersnaam").fill(name);
  await page.getByLabel("E-mailadres").fill(`${name}@example.test`);
  await page.getByLabel("Wachtwoord").fill(PASSWORD);
  await page.getByText("Drugsdealer").click();
  await page.getByLabel("Ik ben 18 jaar of ouder.").check();
  await page.getByRole("button", { name: "Account maken" }).click();
  await expect(page).toHaveURL(/\/misdaad$/);
}

test("nieuwe speler pleegt binnen 2 minuten een misdaad", async ({ page }) => {
  const started = Date.now();
  await page.goto("/");
  await page.getByRole("link", { name: "Account maken" }).click();
  await register(page, unique("nieuw"));
  await expect(status(page)).toContainText("$500");
  await page.getByRole("button", { name: /Plegen: Portemonnee/ }).dblclick();
  await expect(page.getByRole("status")).toContainText(/Gelukt|Mislukt/);
  await expect(page.getByRole("button", { name: /Plegen: Portemonnee/ })).toBeDisabled();
  expect(Date.now() - started).toBeLessThan(120_000);
  await page.goto("/hoofdkwartier");
  // Dubbelklik telt als één poging.
  await expect(page.getByRole("row", { name: /^Portemonnee/ })).toContainText(/[01]1$/);
});

test("bank, verificatie en overmaken", async ({ page, browser }) => {
  const [sender, receiver] = [unique("van"), unique("naar")];
  const other = await browser.newPage();
  await register(other, receiver);
  await register(page, sender);

  await page.goto("/bank");
  await page.getByLabel("Bedrag").fill("300");
  await page.getByRole("button", { name: "Storten" }).click();
  await expect(page.getByRole("status")).toHaveText("$300 gestort.");
  await expect(page.getByLabel("Speler", { exact: true })).toHaveCount(0);

  await page.goto(await mailLink(sender, "/verifieren"));
  await page.getByRole("button", { name: "Bevestigen" }).click();
  await expect(page.getByRole("status")).toContainText("bevestigd");

  await page.goto("/bank");
  await page.getByLabel("Speler", { exact: true }).fill(receiver);
  await page.getByLabel("Bedrag").nth(1).fill("1.000");
  await page.getByRole("button", { name: "Overmaken" }).click();
  await expect(page.getByRole("status")).toHaveText("Er staat niet genoeg op je bank.");
  await page.getByLabel("Speler", { exact: true }).fill(receiver);
  await page.getByLabel("Bedrag").nth(1).fill("120");
  await page.getByRole("button", { name: "Overmaken" }).click();
  await expect(page.getByRole("status")).toContainText("$120 overgemaakt");
  await other.goto("/bank");
  await expect(status(other)).toContainText("$120");
  await other.close();
});

test("wachtwoord herstellen en opnieuw inloggen", async ({ page, context }) => {
  const name = unique("reset");
  await register(page, name);
  await context.clearCookies();
  await page.goto("/wachtwoord-vergeten");
  await page.getByLabel("E-mailadres").fill(`${name}@example.test`);
  await page.getByRole("button", { name: "Link sturen" }).click();
  await expect(page.getByRole("status")).toContainText("Als dit adres");
  await page.goto(await mailLink(name, "/wachtwoord-herstellen"));
  await page.getByLabel("Nieuw wachtwoord").fill("nieuw-wachtwoord");
  await page.getByRole("button", { name: "Wachtwoord opslaan" }).click();
  await page.getByLabel("E-mailadres").fill(`${name}@example.test`);
  await page.getByLabel("Wachtwoord", { exact: true }).fill("nieuw-wachtwoord");
  await page.getByRole("button", { name: "Inloggen" }).click();
  await expect(page).toHaveURL(/\/hoofdkwartier$/);
});

test("vrienden en uitnodigen", async ({ page, browser }) => {
  const [a, b] = [unique("an"), unique("bo")];
  await register(page, a);
  const other = await browser.newPage();
  await register(other, b, `?via=${a}`);
  await other.goto("/vrienden");
  await other.getByLabel("Spelersnaam").fill(a);
  await other.getByRole("button", { name: "Verzoek sturen" }).click();
  await expect(other.getByRole("status")).toContainText("Verzoek verstuurd");
  await page.goto("/vrienden");
  await page.getByRole("button", { name: "Accepteren" }).click();
  await expect(page.getByRole("heading", { name: "Je vrienden" })).toBeVisible();
  await expect(page.getByRole("link", { name: b })).toBeVisible();
  await page.goto("/uitnodigen");
  await expect(page.getByRole("cell", { name: b })).toBeVisible();
  await other.close();
});

test("weigert bezoekers zonder sessie en acties vanaf een andere site", async ({ page, request }) => {
  await page.goto("/bank");
  await expect(page).toHaveURL(/\/inloggen$/);

  await register(page, unique("csrf"));
  let captured: { url: string; headers: Record<string, string>; body: Buffer } | undefined;
  await page.goto("/bank");
  await page.route("**/bank", async (route) => {
    const r = route.request();
    if (r.method() !== "POST") return route.continue();
    captured = { url: r.url(), headers: await r.allHeaders(), body: r.postDataBuffer()! };
    await route.abort();
  });
  await page.getByLabel("Bedrag").fill("100");
  await page.getByRole("button", { name: "Storten" }).click();
  await expect.poll(() => captured).toBeTruthy();
  const { "content-length": _, host: __, ...headers } = captured!.headers;
  const cookie = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const send = (origin: string) =>
    request.post(captured!.url, { headers: { ...headers, cookie, origin }, data: captured!.body });
  expect((await send("https://kwaad.example")).status()).toBe(500);
  await page.unroute("**/bank");
  await page.goto("/bank");
  await expect(status(page)).toContainText("$500");
  // Zelfde verzoek, juiste herkomst: dit lukt wel.
  expect((await send(new URL(captured!.url).origin)).status()).toBe(200);
  await page.goto("/bank");
  await expect(status(page)).toContainText("$400");
});

test("fase 2: gereedschap kopen, auto stelen, reizen en smokkelen", async ({ page }) => {
  await register(page, unique("twee"));
  await page.goto("/reizen");
  await page.getByRole("button", { name: "Spanje" }).click();
  await expect(page.getByRole("status")).toContainText("Je bent nu in Spanje");
  await page.goto("/smokkelen");
  await page.getByRole("button", { name: "Kopen" }).first().click();
  await expect(page.getByRole("status").first()).toContainText("Bier gekocht");
  await page.getByRole("button", { name: "Verkopen" }).first().click();
  await expect(page.getByRole("status").first()).toContainText("Bier verkocht");
  await page.goto("/winkel");
  await page.getByRole("button", { name: "Kopen: Schroevendraaier" }).click();
  await expect(page.getByRole("status")).toContainText("Schroevendraaier gekocht");
  await page.goto("/pimpen");
  await page.getByRole("button", { name: "Pimpen", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("ook voor jou");
  await page.goto("/auto-stelen");
  await page.getByRole("button", { name: "Auto stelen" }).click();
  await expect(page.getByRole("status")).toContainText(/Gelukt|Mislukt|alarm/);
  expect((await page.goto("/owner"))!.status()).toBe(404);
});

test("fase 3: wapen kopen, powerlijst en veiligheid", async ({ page, browser }) => {
  const other = await browser.newPage();
  await register(other, unique("doel"));
  await other.close();
  await register(page, unique("drie"));
  await page.goto("/winkel");
  await page.getByLabel("Aantal Leren jas").fill("1");
  await page.getByLabel("Aantal Boksbeugel").fill("2");
  await expect(page.getByRole("button", { name: "Kopen: Boksbeugel" })).toBeDisabled();
  await page.getByLabel("Aantal Boksbeugel").fill("1");
  await page.getByRole("button", { name: "Kopen: Boksbeugel" }).click();
  await expect(page.getByRole("status")).toContainText("Je power stijgt met 5");
  await expect(page.getByRole("status")).toBeInViewport();
  await page.goto("/powerlijst");
  await expect(page.getByText("Nieuwkomer").first()).toBeVisible();
  for (const path of ["/moord", "/premies", "/politie", "/kogels", "/veiligheid"]) {
    expect((await page.goto(path))!.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("fase 4: menu met tabbladen, families en aanmelden", async ({ page, isMobile }) => {
  await register(page, unique("vier"));
  if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("navigation", { name: "Hoofdmenu" }).getByRole("link", { name: "Familie" }).click();
  await expect(page.getByText("Je zit nog niet in een familie.")).toBeVisible();
  await page.getByRole("navigation", { name: "Familie" }).getByRole("link", { name: "Alle families" }).click();
  await page.getByLabel("Naam").fill("De Testers");
  await page.getByRole("button", { name: "Oprichten" }).click();
  await expect(page.getByRole("status")).toContainText("minimaal Shoplifter");
  for (const path of ["/familie-bank", "/familie-bouwen", "/familie-oorlog", "/familie-forum"]) {
    expect((await page.goto(path))!.status()).toBe(200);
    await expect(page.getByText("Je zit nog niet in een familie.")).toBeVisible();
  }
});

test("fase 5: casino, lobby en handjedruk", async ({ page }) => {
  await register(page, unique("vijf"));
  await page.goto("/casino/number");
  await page.getByLabel("Nummer").fill("3");
  await page.getByLabel("Inzet").fill("10");
  await page.getByRole("button", { name: "Spelen" }).click();
  await expect(page.getByRole("status")).toContainText("Het nummer is");
  await page.goto("/casino/highlow");
  await page.getByLabel("Inzet").fill("10");
  await page.getByRole("button", { name: "Spelen" }).click();
  await expect(page.getByLabel("Dichte kaart")).toBeVisible();
  await page.getByRole("button", { name: /Hoger|Lager/ }).and(page.locator(":enabled")).first().click();
  await expect(page.getByRole("status")).toContainText("De volgende kaart is");
  await page.goto("/groepsmisdaad?soort=ORGANIZED");
  await page.getByRole("button", { name: "Lobby openen" }).click();
  await expect(page.getByRole("heading", { name: "Jouw lobby in Nederland" })).toBeVisible();
  await page.getByRole("button", { name: "Gereed", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Gereed", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Lobby sluiten" }).click();
  await expect(page.getByRole("button", { name: "Lobby openen" })).toBeVisible();
  for (const path of ["/races", "/loterij", "/handjedruk", "/casino", "/casino/poker"]) expect((await page.goto(path))!.status()).toBe(200);
});

test("fase 6: eigendommen, plattegrond, beurs en marktplaats", async ({ page }) => {
  await register(page, unique("zes"));
  await page.goto("/eigendommen");
  await page.getByLabel("Aantal Hout").fill("0");
  await expect(page.getByRole("button", { name: "Kopen: Hout" })).toBeDisabled();
  await page.goto("/plattegrond");
  await page.getByRole("link", { name: /^Spot 12,/ }).click();
  await expect(page.getByRole("heading", { name: "Spot 12" })).toBeVisible();
  await page.goto("/hoofdkwartier");
  await expect(page.getByText("Spots en land")).toBeVisible();
  for (const path of ["/landowner", "/beurs", "/marktplaats"]) {
    expect((await page.goto(path))!.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
