/**
 * ALLE balanswaarden van het spel staan in dit bestand.
 *
 * - Geld: BigInt in hele dollars.
 * - Kansen: basispunten. 10.000 = 100%, 50 = 0,5%.
 * - Tijden: seconden, tenzij de naam iets anders zegt.
 * - [START] = startwaarde, nog niet door jou vastgesteld. Pas gerust aan.
 */

const MINUTE = 60;
const HOUR = 60 * MINUTE;

export const BP = 10_000;

export const START = {
  cash: 500n, // [START]
  country: "Nederland", // [START]
  health: 100,
} as const;

/** Namen, drank, drugs, eerpunten en moordpunten uit de opdracht. `points` is [START]. */
export const RANKS = [
  { name: "Empty-Suit", points: 0, drink: 1, drugs: 0, honorPerWeek: 0, murderPoints: 0 },
  { name: "Delivery Boy", points: 10, drink: 2, drugs: 0, honorPerWeek: 0, murderPoints: 0 },
  { name: "Picciotto", points: 40, drink: 5, drugs: 1, honorPerWeek: 60, murderPoints: 0 },
  { name: "Shoplifter", points: 100, drink: 7, drugs: 2, honorPerWeek: 70, murderPoints: 0 },
  { name: "Pickpocket", points: 220, drink: 10, drugs: 4, honorPerWeek: 80, murderPoints: 0 },
  { name: "Thief", points: 420, drink: 15, drugs: 5, honorPerWeek: 90, murderPoints: 10 },
  { name: "Associate", points: 750, drink: 20, drugs: 7, honorPerWeek: 100, murderPoints: 10 },
  { name: "Mobster", points: 1_250, drink: 25, drugs: 8, honorPerWeek: 110, murderPoints: 30 },
  { name: "Soldier", points: 2_000, drink: 30, drugs: 10, honorPerWeek: 120, murderPoints: 60 },
  { name: "Swindler", points: 3_100, drink: 35, drugs: 11, honorPerWeek: 130, murderPoints: 70 },
  { name: "Assassin", points: 4_700, drink: 40, drugs: 13, honorPerWeek: 140, murderPoints: 80 },
  { name: "Local Chief", points: 7_000, drink: 45, drugs: 14, honorPerWeek: 150, murderPoints: 120 },
  { name: "Chief", points: 10_500, drink: 50, drugs: 16, honorPerWeek: 160, murderPoints: 160 },
  { name: "Bruglione", points: 15_500, drink: 60, drugs: 17, honorPerWeek: 170, murderPoints: 220 },
  { name: "Godfather", points: 23_000, drink: 70, drugs: 20, honorPerWeek: 180, murderPoints: 300 },
] as const;

/** De effecten worden actief zodra winkel (fase 3) en familie (fase 4) er zijn. */
export const PLAYER_TYPES = {
  POLICE: {
    name: "Politie",
    description: "Je familiegeld gaat naar de bank.",
    weaponDiscountBp: 0,
    weaponPowerBonusBp: 0,
  },
  DEALER: {
    name: "Drugsdealer",
    description: "Wapens zijn 5% goedkoper. Je familiegeld komt deels contant.",
    weaponDiscountBp: 500,
    weaponPowerBonusBp: 0,
  },
  SCIENTIST: {
    name: "Wetenschapper",
    description: "Je krijgt 5% meer power bij wapenaankopen.",
    weaponDiscountBp: 0,
    weaponPowerBonusBp: 500,
  },
} as const;

/** Wachttijden. `phase` is de fase waarin de actie speelbaar wordt. */
export const COOLDOWNS = {
  crime: { name: "Misdaad", seconds: 90, phase: 1 },
  stealCar: { name: "Auto stelen", seconds: 5 * MINUTE, phase: 2 },
  kidnap: { name: "Gijzelen", seconds: 5 * MINUTE, phase: 2 },
  pimp: { name: "Pimpen", seconds: 5 * MINUTE, phase: 2 },
  shoot: { name: "Schieten", seconds: 30 * MINUTE, phase: 3 },
  heroicDungeon: { name: "Heroic dungeon", seconds: 2 * HOUR, phase: 5 },
  highwayRobbery: { name: "Snelwegoverval", seconds: 3 * HOUR, phase: 5 },
  organizedCrime: { name: "Georganiseerde misdaad", seconds: 12 * HOUR, phase: 5 },
  landownerRobbery: { name: "Landowner-overval", seconds: 24 * HOUR, phase: 6 },
} as const;
export type CooldownAction = keyof typeof COOLDOWNS;

export const CRIME = {
  maxChanceBp: 8_500, // [START]
  /** Ervaring per poging op dezelfde misdaad. */
  gainPerSuccessBp: 50, // [START]
  gainPerFailureBp: 20, // [START]
  /** Kans op gevangenis na een mislukte poging. */
  jailChanceBp: 3_500, // [START]
  jailSeconds: { min: 60, max: 180 }, // [START]
} as const;

/** [START] Alle opties. De lichtste misdaad start op 40%, de zwaarste op 10%. */
export const CRIMES = [
  { id: "markt", name: "Portemonnee rollen op de markt", startChanceBp: 4_000, reward: { min: 40n, max: 120n }, rankPoints: 2 },
  { id: "fiets", name: "Fietsen meenemen bij het station", startChanceBp: 3_000, reward: { min: 100n, max: 300n }, rankPoints: 3 },
  { id: "kassa", name: "Kassa van een nachtwinkel legen", startChanceBp: 2_200, reward: { min: 300n, max: 800n }, rankPoints: 4 },
  { id: "villa", name: "Inbreken in een villa", startChanceBp: 1_600, reward: { min: 800n, max: 2_000n }, rankPoints: 5 },
  { id: "juwelier", name: "Juwelier overvallen", startChanceBp: 1_000, reward: { min: 2_500n, max: 6_000n }, rankPoints: 6 },
] as const satisfies readonly CrimeConfig[];

export interface CrimeConfig {
  id: string;
  name: string;
  startChanceBp: number;
  reward: { min: bigint; max: bigint };
  rankPoints: number;
}

export const BANK = {
  /** Grootste bedrag per opdracht. Ruim binnen BIGINT. */
  maxAmount: 1_000_000_000_000_000n,
} as const;

/** Beloning voor de aanbrenger. Pas na verificatie en het halen van deze rang. */
export const REFERRAL = {
  reward: 5_000n, // [START]
  minRankIndex: 2, // [START] Picciotto
} as const;

export const FRIENDS = { maxPerPlayer: 200 } as const; // [START]

export const PROFILE = { nameMin: 3, nameMax: 20, bioMax: 500 } as const;

export const SECURITY = {
  passwordMin: 10,
  passwordMax: 128,
  sessionDays: 30,
  verifyTokenHours: 48,
  resetTokenMinutes: 60,
  /** Zo lang blijft het resultaat van een actie bewaard tegen dubbelklikken. */
  actionKeyHours: 24,
} as const;

/** Maximumaantal pogingen per venster. */
export const RATE_LIMITS = {
  register: { max: 20, seconds: HOUR },
  loginPerAddress: { max: 10, seconds: 15 * MINUTE },
  loginPerEmail: { max: 50, seconds: 15 * MINUTE },
  resetPerAddress: { max: 10, seconds: HOUR },
  resetPerEmail: { max: 3, seconds: HOUR },
  verifyMail: { max: 5, seconds: HOUR },
  action: { max: 120, seconds: MINUTE },
} as const;
export type RateLimitName = keyof typeof RATE_LIMITS;

/** Computerspelers. Ze spelen via dezelfde regels als echte spelers. */
export const BOTS = {
  /** Elke ronde van de worker (15 s) doet een bot met kans 1 op `oneIn` iets. */
  oneIn: 40, // [START] gemiddeld elke 10 minuten
  depositOneIn: 4, // [START]
  transferOneIn: 25, // [START]
  /** Een naam erbij is een bot erbij. */
  names: [
    "Rooie_Sjaak", "Tante_Bep", "KadeKees", "Lange_Leo", "Nachtuil", "DeSlager", "Mickey_M", "Zwarte_Riet",
    "Knakenboer", "Dokter_D", "Stille_Willem", "Fikkie", "La_Rubia", "Bolle_Jan", "Pietje_Precies", "Havenrat",
    "Koude_Kees", "Madame_Zee", "Gouden_Ko", "Spijker", "Oom_Toon", "Viktor_K", "Scheepje", "DeNotaris",
    "Luie_Lou", "Mira_Mes", "Kleine_Cor", "Jimmy_Zes", "RattenRob", "Bella_B", "Schele_Hans", "Tik_Tak",
    "DeBoekhouder", "Natte_Nico", "Sigaren_Sam", "Dolle_Dirk", "Rosa_Rook", "Mank_Mo", "BlauweBram", "Zus_Zwart",
  ],
} as const;

/** Periodieke taken, in seconden. */
export const JOBS = {
  referralRewards: 5 * MINUTE,
  economySnapshot: HOUR,
  cleanup: 24 * HOUR,
} as const;
