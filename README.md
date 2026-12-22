# Nachthaven

Tekstgebaseerde multiplayer maffia-RPG voor de browser. Next.js, TypeScript, PostgreSQL, Prisma, Tailwind.

**Stand: fase 6.** Account, rangen, grootboek, misdaad en bank. Auto's, gijzelen, pimpen, gevangenis, reizen en smokkelen. Winkel, Attack, detective, moord, premies, politie, ziekenhuis en veiligheid. Families met rollen, bank, gebouwen, energie, uurloon, oorlog en forum. Groepsmisdaden met lobby's, casino met eigenaren, loterij, handjedruk en races. Eigendommen, plattegrond met spots, landowner, beurs en marktplaats.

## Zonder installatie spelen (solo)

`npm run build:solo` maakt `dist/nachthaven.html`: één bestand dat in elke browser werkt, zonder server. Je speelt met de bots, niet met andere mensen. Regels en kansen komen uit dezelfde bestanden als het echte spel. De voortgang staat in je browser.

## Starten met Docker

```bash
docker compose up --build
```

- Spel: http://localhost:3000
- Mail (verificatie, wachtwoord herstellen): http://localhost:8025

Proefspelers toevoegen:

```bash
docker compose run --rm -e ALLOW_SEED=true app npm run db:seed
```

Dat geeft `demo@example.test`, `demosoldier@example.test` en `demoadmin@example.test`, met wachtwoord `nachthaven-demo`. Gebruik dit nooit op een openbare server.

## Ontwikkelen zonder Docker voor de app

Nodig: Node 22 en Docker voor database en mail.

```bash
cp .env.example .env
docker compose up -d db mailpit
npm install
npm run db:migrate
npm run db:seed
npm run dev        # in een tweede venster: npm run worker
```

## Testen

Maak één keer de wegwerpdatabases aan. Tests en simulatie maken die leeg.

```bash
docker compose exec db createdb -U nachthaven nachthaven_test
docker compose exec db createdb -U nachthaven nachthaven_sim
```

| Opdracht | Wat |
|---|---|
| `npm test` | Spelregels en integratie, ook gelijktijdige verzoeken op saldo's |
| `npm run build && npm run test:e2e` | Hoofdflows in de browser. Eerste keer: `npx playwright install chromium` |
| `npm run simulate` | 1.000 spelers, 30 dagen. Kleiner: `npm run simulate -- --players 100 --days 3` |
| `npm run typecheck` | TypeScript strict |

GitHub draait dit bij elke push naar `main`, plus de migraties en de Docker-build. De uitslag van de grote simulatie staat in [docs/](docs/).

## Indeling

| Map | Inhoud |
|---|---|
| `src/config/balance.ts` | **Alle** balanswaarden. `[START]` is een startwaarde om nog vast te stellen |
| `src/config/menu.ts` | Hoofdmenu en tabbladen |
| `src/config/site.ts` | Naam van het spel |
| `src/game/` | Pure spelregels, zonder database |
| `src/server/` | Grootboek, locking, accounts, periodieke taken |
| `src/app/`, `src/components/` | Schermen |
| `src/art/` | Eigen afbeeldingen als SVG |
| `src/worker/` | Proces voor periodieke taken |
| `src/simulation/` | Simulatie via dezelfde servercode |

## Zo blijft geld kloppen

1. Elke spelersactie loopt via `runPlayerAction`: één transactie, spelers gelockt op volgorde van id.
2. Elk formulier heeft een unieke sleutel. Dezelfde sleutel wordt één keer uitgevoerd, ook bij dubbelklikken.
3. Saldo's veranderen alleen in `post()` in `src/server/ledger.ts`. Elke boeking telt op tot nul.
4. Nieuw geld komt van een `BRON_`-rekening. Zo is alle geldgroei te verklaren.
5. De database dwingt het af: geen negatief saldo, geen scheve boeking, geen wijziging in het grootboek.

## Bots

De worker laat 200 computerspelers meespelen: misdaden plegen, gijzelen, auto's stelen en verkopen, pimpen, uitbreken, reizen, smokkelen, wapens kopen, aanvallen, politie schieten, storten, overmaken en vriendschapsverzoeken accepteren. Aantal en tempo staan onder `BOTS` in `balance.ts`. Ze gebruiken dezelfde servercode als echte spelers. Ze hebben tien eigen families en nemen iedereen aan die zich meldt. Bots kunnen echte spelers aanvallen en vermoorden en familieoorlog voeren, volgens dezelfde regels. Ze spelen alle casinospellen en kopen casino-objecten, eigendommen, spots, land en aandelen. Ze handelen op de marktplaats. Ze laten altijd spots, landen en casino-objecten over voor spelers. Ze vullen open lobby's aan en nemen uitdagingen aan. `Player.isBot` houdt hun data apart, bijvoorbeeld:

```sql
SELECT p."isBot", c."crimeId", COUNT(*), AVG(c."success"::int) AS gelukt, SUM(c."reward") AS buit
FROM "CrimeAttempt" c JOIN "Player" p ON p."id" = c."playerId" GROUP BY 1, 2 ORDER BY 1, 2;
```

## Owner mode

Voor testen: wachttijden wissen, geld geven, rang en land zetten, alle spullen krijgen. Zichtbaar in het menu voor beheerders als `OWNER_TOOLS=true`. Docker Compose zet dit lokaal aan. Log in als `demoadmin@example.test`. Elk gebruik staat in de auditlog en geld loopt via `BRON_OWNER`.

## Vóór livegang

- Zet `OWNER_TOOLS` uit.
- Stel een eigen `APP_SECRET` in, een `APP_URL` met `https://` en een echte mailserver.
- Zet `TRUST_PROXY=true` alleen achter een eigen proxy die `X-Forwarded-For` invult. Zonder proxy telt de rate limit op inloggen en registreren voor alle bezoekers samen.
- Account verwijderen en een privacyverklaring ontbreken nog. Beide zijn nodig voor de AVG.
