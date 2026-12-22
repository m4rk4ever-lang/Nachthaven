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
  country: "Nederland", // [START] eerste land van COUNTRIES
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
  /** Geldt voor een moordpoging. */
  shoot: { name: "Schieten", seconds: 30 * MINUTE, phase: 3 },
  heroicDungeon: { name: "Heroic dungeon", seconds: 2 * HOUR, phase: 5 },
  highwayRobbery: { name: "Snelwegoverval", seconds: 3 * HOUR, phase: 5 },
  organizedCrime: { name: "Georganiseerde misdaad", seconds: 12 * HOUR, phase: 5 },
  attack: { name: "Attack", seconds: 10 * MINUTE, phase: 3 }, // [START]
  familyWar: { name: "Familie aanvallen", seconds: HOUR, phase: 4 }, // [START]
  spotAttack: { name: "Spot aanvallen", seconds: HOUR, phase: 6 }, // [START]
  range: { name: "Schietbaan", seconds: 10 * MINUTE, phase: 3 }, // [START]
  hide: { name: "Onderduiken", seconds: 12 * HOUR, phase: 3 }, // [START]
  travel: { name: "Reizen", seconds: 75 * MINUTE, phase: 2 },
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

/** [START] Gijzelen werkt als misdaad: hogere opbrengst, meer rangvordering, lagere kans. */
export const KIDNAPS = [
  { id: "winkelier", name: "Winkelier", startChanceBp: 2_000, reward: { min: 2_000n, max: 6_000n }, rankPoints: 10 },
  { id: "vastgoed", name: "Vastgoedhandelaar", startChanceBp: 1_200, reward: { min: 8_000n, max: 20_000n }, rankPoints: 16 },
  { id: "bankdirecteur", name: "Bankdirecteur", startChanceBp: 600, reward: { min: 30_000n, max: 80_000n }, rankPoints: 25 },
] as const satisfies readonly CrimeConfig[];

export const CAR_THEFT = {
  startChanceBp: 2_500, // [START]
  rankPoints: 8, // [START]
  damage: { min: 5, max: 70 }, // [START] procent
  /** Kans dat gereedschap breekt na een mislukte poging. */
  toolBreaksBp: 2_000, // [START]
  garageSize: 20, // [START]
} as const;

/** [START] Je gebruikt altijd je beste gereedschap. */
export const TOOLS = [
  { id: "schroevendraaier", name: "Schroevendraaier", price: 250n, bonusBp: 0 },
  { id: "lockpicks", name: "Lockpickset", price: 1_500n, bonusBp: 800 },
  { id: "zender", name: "Codezender", price: 10_000n, bonusBp: 1_800 },
] as const;

/** [START] Bedachte modellen. `weight` is hoe vaak je de auto vindt. */
export const CARS = [
  { id: "duin", name: "Duin 1100", price: 600n, weight: 300 },
  { id: "kievit", name: "Kievit Kombi", price: 1_500n, weight: 260 },
  { id: "polder", name: "Polder GT", price: 4_000n, weight: 190 },
  { id: "brasem", name: "Brasem V6", price: 9_000n, weight: 120 },
  { id: "havik", name: "Havik Coupé", price: 18_000n, weight: 70 },
  { id: "noorderlicht", name: "Noorderlicht S", price: 40_000n, weight: 38 },
  { id: "wolfram", name: "Wolfram 12", price: 90_000n, weight: 16 },
  { id: "kroon", name: "Kroon Imperiaal", price: 200_000n, weight: 6 },
] as const;

export const CAR_TRADE = {
  /** Deel van de waarde dat je bij verkoop krijgt. */
  sellBp: 7_500, // [START]
  /** Reparatie kost dit deel van de verloren waarde. */
  repairBp: 6_000, // [START]
} as const;

export const JAIL = {
  breakoutStartBp: 3_000, // [START]
  breakoutMaxBp: 9_000, // [START]
  gainPerSuccessBp: 200, // [START]
  gainPerFailureBp: 50, // [START]
  /** Uit de opdracht: 0,25 procentpunt per 5 minuten. */
  decayBp: 25,
  decaySeconds: 5 * MINUTE,
  rankPoints: 3, // [START]
  /** Uitkopen: prijs per resterende seconde. */
  buyoutPerSecond: 50n, // [START]
  /** [START] Drempels voor de zeven uitbreekrangen, in ervaring. */
  ranksBp: [0, 200, 600, 1_200, 2_200, 3_600, 5_500],
} as const;

/** [START] De eerste is het startland. */
export const COUNTRIES = ["Nederland", "België", "Duitsland", "Frankrijk", "Spanje", "Italië", "Marokko", "Colombia"] as const;
export type Country = (typeof COUNTRIES)[number];

/** Reistijden uit de opdracht, prijzen zijn [START]. */
export const PLANES = [
  { id: "vliegtuig1", name: "Vliegtuigklasse 1", price: 50_000n, travelSeconds: 60 * MINUTE },
  { id: "vliegtuig2", name: "Vliegtuigklasse 2", price: 150_000n, travelSeconds: 50 * MINUTE },
  { id: "vliegtuig3", name: "Vliegtuigklasse 3", price: 400_000n, travelSeconds: 40 * MINUTE },
  { id: "vliegtuig4", name: "Vliegtuigklasse 4", price: 1_000_000n, travelSeconds: 30 * MINUTE },
] as const;

/** [START] Elk uur krijgt elk land een nieuwe prijs tussen min en max. */
export const GOODS = [
  { id: "bier", name: "Bier", kind: "drink", min: 100, max: 350 },
  { id: "wijn", name: "Wijn", kind: "drink", min: 250, max: 800 },
  { id: "whisky", name: "Whisky", kind: "drink", min: 600, max: 2_000 },
  { id: "wiet", name: "Wiet", kind: "drugs", min: 1_000, max: 3_000 },
  { id: "xtc", name: "XTC", kind: "drugs", min: 2_500, max: 7_000 },
  { id: "cocaine", name: "Cocaïne", kind: "drugs", min: 6_000, max: 16_000 },
] as const;

export const SMUGGLE = { rankPointsPerHour: 12, keepPriceHours: 48 } as const; // [START]

export const PIMP = {
  maxPerAction: 40,
  /** Per uur, uit de opdracht. */
  streetIncome: 15n,
  windowIncome: 40n,
  windowCost: 20n,
  /** [START] Hoogste aantal per keer bij de laagste rang. Groeit per rang tot maxPerAction bij Godfather. */
  startPerAction: 5,
  /** [START] Maximum per rang, van Empty-Suit tot Godfather. Anders groeit het inkomen onbeperkt. */
  maxPerRank: [50, 100, 200, 350, 550, 800, 1_100, 1_500, 2_000, 3_000, 4_200, 6_000, 8_500, 12_000, 16_000],
  /** [START] Zoveel uur inkomen blijft staan als je niet ophaalt. */
  maxHours: 24,
  rankPoints: 2, // [START]
} as const;

/** Grootste aantal per aankoop in de winkel. */
export const SHOP = { maxPerPurchase: 10_000 } as const;

/** [START] Elk stuk telt op bij je power. Drugsdealers betalen 5% minder voor wapens, wetenschappers krijgen 5% meer power bij wapens. */
export const WEAPONS = [
  { id: "boksbeugel", name: "Boksbeugel", price: 500n, power: 5 },
  { id: "mes", name: "Mes", price: 1_500n, power: 16 },
  { id: "pistool", name: "Pistool", price: 6_000n, power: 66 },
  { id: "revolver", name: "Revolver", price: 12_000n, power: 135 },
  { id: "jachtgeweer", name: "Jachtgeweer", price: 30_000n, power: 350 },
  { id: "machinepistool", name: "Machinepistool", price: 75_000n, power: 900 },
  { id: "sluipschutter", name: "Sluipschuttersgeweer", price: 200_000n, power: 2_500 },
  { id: "granaatwerper", name: "Granaatwerper", price: 600_000n, power: 7_800 },
] as const;
export const DEFENSES = [
  { id: "jas", name: "Leren jas", price: 800n, power: 8 },
  { id: "helm", name: "Helm", price: 4_000n, power: 43 },
  { id: "vest", name: "Kogelvrij vest", price: 18_000n, power: 205 },
  { id: "hond", name: "Waakhond", price: 45_000n, power: 530 },
  { id: "deur", name: "Gepantserde deur", price: 150_000n, power: 1_850 },
] as const;

export const ATTACK = {
  /** Kans = 50% + voorsprong in power, tot het maximum. */
  baseChanceBp: 5_000, // [START]
  maxChanceBp: 9_000, // [START]
  /** Deel van het contante geld van het doelwit. */
  lootBp: { min: 2_000, max: 6_000 }, // [START]
  rankPoints: 5, // [START]
  /** Gezondheid die een mislukte aanval kost. */
  failDamage: { min: 5, max: 15 }, // [START]
} as const;

export const PROTECTION = {
  /** Uit de opdracht: 30 minuten, of 45 bij meer dan 5 spots. Spots komen in fase 6. */
  seconds: 30 * MINUTE,
  secondsManySpots: 45 * MINUTE,
  manySpots: 5,
  price: 5_000n, // [START]
  newcomerHours: 72, // [START] vervalt zodra je zelf aanvalt
  afterDeathHours: 24, // [START]
  hideHours: [2, 4, 8], // [START]
  hidePricePerHour: 2_500n, // [START]
} as const;

export const DETECTIVE = {
  hours: [1, 2, 3, 4],
  followHours: 2,
  pricePerHour: 5_000n, // [START]
  /** [START] Zoektijd is willekeurig tussen min en max minuten. Vier uur huren vindt dus altijd. */
  searchMinutes: { min: 10, max: 240 },
} as const;

export const MURDER = {
  /** [START] Kogels per rang van het doelwit, van Empty-Suit tot Godfather. */
  baseBullets: [50, 100, 200, 350, 550, 800, 1_200, 1_700, 2_400, 3_300, 4_500, 6_000, 8_000, 10_500, 14_000],
  /** Moordervaring in basispunten. Bij het maximum heb je de helft van de kogels nodig. */
  maxExperienceBp: 10_000, // [START]
  /** [START] Heeft het doelwit meer power dan de dader, dan zijn er tot zoveel keer meer kogels nodig. */
  maxPowerFactor: 5,
  /** Dempt het verschil bij weinig power. */
  powerBase: 1_000,
  maxRanksAhead: 1, // doelwitten met 2 of meer rangen voorsprong kunnen niet
  killerShareBp: 8_000,
  heirShareBp: 1_500,
  rankPoints: 40, // [START]
} as const;

export const RANGE = { bullets: 10, price: 1_000n, gainBp: 100 } as const; // [START]

/** [START] `factorBp` vermenigvuldigt het aantal kogels dat een dader nodig heeft. */
export const HOMES = [
  { id: "geen", name: "Geen woning", price: 0n, factorBp: 10_000 },
  { id: "zolder", name: "Zolderkamer", price: 10_000n, factorBp: 12_000 },
  { id: "rijtjeshuis", name: "Rijtjeshuis", price: 75_000n, factorBp: 15_000 },
  { id: "penthouse", name: "Penthouse", price: 400_000n, factorBp: 20_000 },
  { id: "landhuis", name: "Landhuis", price: 1_500_000n, factorBp: 30_000 },
] as const;
export const GUARDS = { max: 10, price: 20_000n, factorBp: 1_500 } as const; // [START]

export const HOSPITAL = { pricePerPoint: 100n } as const; // [START]

export const FACTORY = { perRound: 400, maxStock: 20_000, price: 25n } as const; // [START] per land

export const POLICE = {
  roundSeconds: 15 * MINUTE,
  agents: 10, // [START] per land per ronde, voor alle spelers samen
  bullets: 20, // [START]
  chanceBp: 4_000, // [START] plus de helft van je moordervaring
  reward: { min: 2_000n, max: 8_000n }, // [START]
  rankPoints: 6, // [START]
  damage: { min: 10, max: 25 }, // [START]
  minHealth: 26, // [START] daaronder is het te gevaarlijk
} as const;

export const BOUNTY = { min: 10_000n, anonymousExtraBp: 2_500, buyOffTimes: 2n, revealTimes: 3n } as const; // min is [START]

/** Rollen in een familie, van hoog naar laag. */
export const FAMILY_ROLES = ["OWNER", "LEADER", "MANAGER", "RECRUITER", "MEMBER"] as const;
export type FamilyRoleId = (typeof FAMILY_ROLES)[number];
export const FAMILY_ROLE_NAMES: Record<FamilyRoleId, string> = { OWNER: "Owner", LEADER: "Leader", MANAGER: "Manager", RECRUITER: "Recruiter", MEMBER: "Lid" };

/** Rechten per rol. Elk lid mag storten en het forum gebruiken. Rollen geven en verwijderen kan alleen bij wie lager staat. */
export const FAMILY_RIGHTS = {
  recruit: { name: "Aannemen", roles: ["OWNER", "LEADER", "MANAGER", "RECRUITER"] },
  kick: { name: "Verwijderen", roles: ["OWNER", "LEADER", "MANAGER"] },
  build: { name: "Bouwen en energie", roles: ["OWNER", "LEADER", "MANAGER"] },
  attack: { name: "Aanvallen", roles: ["OWNER", "LEADER", "MANAGER"] },
  payout: { name: "Uitbetalen", roles: ["OWNER", "LEADER"] },
  wage: { name: "Uurloon instellen", roles: ["OWNER", "LEADER"] },
  roles: { name: "Rollen geven", roles: ["OWNER", "LEADER"] },
  profile: { name: "Profiel aanpassen", roles: ["OWNER", "LEADER"] },
  disband: { name: "Opheffen", roles: ["OWNER"] },
} as const satisfies Record<string, { name: string; roles: readonly FamilyRoleId[] }>;
export type FamilyRight = keyof typeof FAMILY_RIGHTS;

export const FAMILY = {
  price: 250_000n, // [START]
  minRankIndex: 3, // [START] Shoplifter
  nameMin: 3,
  nameMax: 24,
  bioMax: 1_000,
  /** [START] Waarmee een familie begint. */
  start: { houses: 1, walls: 5, shares: 0, energy: 100 },
  membersPerHouse: 5, // [START]
  newHours: 72, // [START] beschermd tegen oorlog, vervalt als de familie zelf aanvalt
  /** [START] Uurloon = aandelen x bedrag per aandeel, gelijk verdeeld over de leden. */
  maxWagePerShare: 5_000n,
  /** Deel van familiegeld dat contant binnenkomt. De rest gaat naar de bank. */
  cashShareBp: { POLICE: 0, DEALER: 5_000, SCIENTIST: 10_000 }, // DEALER en SCIENTIST zijn [START]
  energyPrice: 250n, // [START]
  maxEnergy: 2_000, // [START]
  /** [START] Verbruik per uur: basis plus 1 per zoveel gebouwen. Zonder energie geen uurloon en geen inkomsten. */
  energyBase: 2,
  buildingsPerEnergy: 5,
} as const;

/** [START] Prijs per stuk uit de familiebank. `income` per uur. */
export const BUILDINGS = {
  houses: { name: "Huis", price: 100_000n, max: 20, income: 0n, text: "Plaats voor 5 leden" },
  walls: { name: "Muur", price: 25_000n, max: 200, income: 0n, text: "Beschermt al het andere" },
  shares: { name: "Aandeel", price: 50_000n, max: 100, income: 0n, text: "Bepaalt het uurloon" },
  labs: { name: "Chemielab", price: 300_000n, max: 20, income: 4_000n, text: "$4.000 per uur" },
  coffeeshops: { name: "Coffeeshop", price: 120_000n, max: 25, income: 1_500n, text: "$1.500 per uur" },
  crusher: { name: "Crusher", price: 400_000n, max: 5, income: 0n, text: "Crusht 10 auto's per uur" },
} as const;
export type BuildingId = keyof typeof BUILDINGS;

export const CRUSHER = { carsPerLevel: 10, /** Waarde in dollars per kogel. */ valuePerBullet: 30n } as const; // [START]

export const FAMILY_WAR = {
  /** Volgorde waarin een aanval schade doet, met kogels per eenheid. Uit de opdracht: alles op = gevallen. */
  order: ["walls", "houses", "shares", "energy"],
  bulletsPer: { walls: 250, houses: 1_500, shares: 500, energy: 10 }, // [START]
  minBullets: 250, // [START]
  /** Deel van de familiebank dat de winnaar krijgt. De rest verdwijnt. */
  winnerShareBp: 5_000, // [START]
  rankPoints: 10, // [START]
} as const;

export const FAMILY_FORUM = { titleMax: 80, bodyMax: 2_000 } as const;

// --- Groepsmisdaden, casino en races (fase 5) -------------------------------

/** Rollen per groepsactie. Een lobby start als alle plekken bezet en gereed zijn. */
export const LOBBIES = {
  HIGHWAY: { name: "Snelwegoverval", cooldown: "highwayRobbery", roles: ["LEADER", "DRIVER"], min: 2 },
  ORGANIZED: { name: "Georganiseerde misdaad", cooldown: "organizedCrime", roles: ["LEADER", "WEAPONS", "CODE", "DRIVER"], min: 4 },
  DUNGEON: { name: "Heroic dungeon", cooldown: "heroicDungeon", roles: ["LEADER", "FIGHTER", "FIGHTER", "FIGHTER", "FIGHTER"], min: 5 },
  BATTLE: { name: "Heroic battle", cooldown: null, roles: ["LEADER", "FIGHTER", "FIGHTER", "FIGHTER"], min: 4 },
  CIRCUIT: { name: "Circuit", cooldown: null, roles: ["LEADER", "RACER", "RACER", "RACER", "RACER", "RACER"], min: 4 },
} as const;
export type LobbyKindId = keyof typeof LOBBIES;
export type LobbyRole = "LEADER" | "DRIVER" | "WEAPONS" | "CODE" | "FIGHTER" | "RACER";
export const LOBBY_ROLE_NAMES: Record<LobbyRole, string> = {
  LEADER: "Leider", DRIVER: "Bestuurder", WEAPONS: "Wapenexpert", CODE: "Codekraker", FIGHTER: "Vechter", RACER: "Racer",
};
export const LOBBY = { hours: 3, minStake: 1_000n, maxStake: 10_000_000n } as const; // [START]

/** Bedragen voor leider, geweren, machine en horloge komen uit de opdracht. De rest is [START]. */
export const ORGANIZED = {
  leaderCost: 25_000n,
  rifle: { price: 25_000n, max: 2 },
  bullets: { min: 1, max: 200 },
  tools: {
    machine: { name: "Decodeermachine", price: 40_000n, chanceBp: 1_000, lootBp: 13_000 },
    watch: { name: "Horloge", price: 20_000n, chanceBp: 400, lootBp: 10_000 },
  },
  baseChanceBp: 3_500,
  chancePerRifleBp: 900,
  chanceForBulletsBp: 1_500,
  chanceForCarBp: 700,
  maxChanceBp: 8_500,
  loot: { min: 250_000n, max: 700_000n },
  shares: { LEADER: 40, WEAPONS: 20, CODE: 20, DRIVER: 20 },
  rankPoints: 60,
} as const;
export const HIGHWAY = {
  weaponPrice: 10_000n, // [START]
  bullets: { min: 1, max: 100 }, // [START]
  baseChanceBp: 4_000, // [START]
  chanceForBulletsBp: 2_000, // [START]
  chanceForCarBp: 1_500, // [START]
  maxChanceBp: 8_500, // [START]
  loot: { min: 60_000n, max: 180_000n }, // [START]
  shares: { LEADER: 50, DRIVER: 50 }, // [START]
  rankPoints: 30, // [START]
} as const;
/** Auto van deze waarde of meer geeft de volle bonus. */
export const GROUP_CAR_VALUE = 40_000n; // [START]
export const GROUP_FAIL = { jailChanceBp: 4_000, jailSeconds: { min: 60, max: 180 }, carDamage: 25 } as const; // [START]

/** [START] Vijf bazen op rij. Elke verslagen baas geeft een beloning, bij verlies stopt het. */
export const DUNGEON = {
  bullets: { min: 50, max: 2_000 },
  bosses: [
    { name: "Baas 1", strength: 500, rewardChanceBp: 9_000, reward: 40_000n },
    { name: "Baas 2", strength: 1_500, rewardChanceBp: 8_000, reward: 80_000n },
    { name: "Baas 3", strength: 4_000, rewardChanceBp: 7_000, reward: 160_000n },
    { name: "Baas 4", strength: 10_000, rewardChanceBp: 6_000, reward: 350_000n },
    { name: "Baas 5", strength: 25_000, rewardChanceBp: 5_000, reward: 1_000_000n },
  ],
  maxChanceBp: 9_500,
  rankPointsPerBoss: 8,
} as const;

export const BATTLE = { minChanceBp: 2_000, maxChanceBp: 8_000 } as const; // [START]

/** Uitbetaling is altijd inclusief de inzet. */
export const CASINO = {
  minBet: 10n, // [START]
  houseMaxBet: 1_000_000n, // [START] zolang niemand het object bezit
  ownerMaxBet: 100_000_000n, // [START]
  objectPrice: 10_000_000n, // [START]
  /** `top` is de hoogste uitbetaling als veelvoud van de inzet. De eigenaar moet dat kunnen betalen. */
  games: {
    blackjack: { name: "Blackjack", top: 5 },
    fruit: { name: "Fruitmachine", top: 50 },
    punto: { name: "Punto banco", top: 9 },
    poker: { name: "Poker", top: 250 },
    highlow: { name: "Hoger lager", top: 13 },
    keno: { name: "Keno", top: 800 },
    war: { name: "Card war", top: 2 },
    number: { name: "Nummerspel", top: 9 },
    roulette: { name: "Roulette", top: 36 },
  },
  /** [START] Gewicht per symbool, met uitbetaling voor drie gelijke. Twee kersen geven 2x. */
  fruit: [
    { id: "kers", weight: 7, three: 5 },
    { id: "citroen", weight: 6, three: 7 },
    { id: "druif", weight: 5, three: 12 },
    { id: "bel", weight: 3, three: 25 },
    { id: "zeven", weight: 2, three: 50 },
  ],
  fruitTwoCherries: 2,
  /** Vijf nummers uit 80, twintig trekkingen. Index = aantal goed. */
  keno: { picks: 5, numbers: 80, drawn: 20, pays: [0, 0, 0, 3, 12, 800] },
  highlowReturnBp: 9_500, // [START]
} as const;
export type CasinoGame = keyof typeof CASINO.games;

export const LOTTERY = { ticketPrice: 1_000n, maxTickets: 1_000, prizeBp: 9_000 } as const; // [START]

/** [START] Handjedruk: inzet per klasse. */
export const ARM_CLASSES = [1_000n, 5_000n, 25_000n, 100_000n, 500_000n, 2_000_000n, 10_000_000n, 50_000_000n] as const;

export const TUNING = {
  engine: { name: "Motor", max: 5, priceBp: 1_500, speed: 9 }, // [START]
  tires: { name: "Banden", max: 5, priceBp: 800, speed: 5 }, // [START]
  stickers: { name: "Stickers", max: 3, priceBp: 200, speed: 1 }, // [START]
} as const;
export type TuningPart = keyof typeof TUNING;
export const RACE = {
  minStake: 100n, // [START]
  maxStake: 10_000_000n, // [START]
  streetChanceBp: 5_000, // uit de opdracht
  damage: { min: 1, max: 8 }, // [START]
  /** Verdeling van de pot op het circuit, in procenten. */
  circuitPrizes: [60, 30, 10], // [START]
} as const;

// --- Bezit en handel (fase 6) -------------------------------------------------

/** [START] Voorwerpen om eigendommen te upgraden. Je koopt ze, vindt ze bij misdaden of handelt erin. */
export const MATERIALS = [
  { id: "hout", name: "Hout", price: 1_000n, findWeight: 60 },
  { id: "staal", name: "Staal", price: 5_000n, findWeight: 28 },
  { id: "glas", name: "Glas", price: 25_000n, findWeight: 10 },
  { id: "marmer", name: "Marmer", price: 100_000n, findWeight: 2 },
] as const;
/** Kans om bij een geslaagde misdaad een voorwerp te vinden. */
export const FIND_CHANCE_BP = 600; // [START]

/** 18 uur en 2 voorwerpen per level komen uit de opdracht. Prijzen en beloningen zijn [START]. */
export const PROPERTY = { upgradeHours: 18, itemsPerLevel: 2, maxLevel: 4, rankPoints: 10 } as const;
export const PROPERTIES = [
  { id: "kiosk", name: "Kiosk", price: 20_000n, material: "hout", reward: 25_000n },
  { id: "garagebox", name: "Garagebox", price: 100_000n, material: "staal", reward: 130_000n },
  { id: "restaurant", name: "Restaurant", price: 500_000n, material: "glas", reward: 650_000n },
  { id: "hotel", name: "Hotel", price: 2_000_000n, material: "marmer", reward: 2_600_000n },
] as const;

/** [START] De plattegrond: per land een raster met spots. */
export const MAP = {
  columns: 8,
  rows: 5,
  price: 100_000n,
  maxSpots: 20,
  /** Gebouwen per niveau. Niveau 0 is lege grond. */
  buildings: [
    { id: "grond", name: "Lege grond", price: 0n, income: 0n },
    { id: "buurtwinkel", name: "Buurtwinkel", price: 60_000n, income: 600n },
    { id: "kantoor", name: "Kantoor", price: 250_000n, income: 2_800n },
    { id: "toren", name: "Toren", price: 1_000_000n, income: 12_000n },
  ],
  maxHours: 24,
  attackBullets: 200,
  minChanceBp: 1_500,
  maxChanceBp: 8_000,
  protectionHours: 12,
  rankPoints: 8,
} as const;

/** [START] Eén landowner per land. */
export const LAND = {
  price: 25_000_000n,
  incomePerHour: 60_000n,
  maxHours: 48,
  jet: { id: "privejet", name: "Privévliegtuig", price: 5_000_000n, travelSeconds: 15 * MINUTE },
  robbery: { baseChanceBp: 3_500, minChanceBp: 1_000, maxChanceBp: 7_000, lootBp: { min: 2_500, max: 6_000 }, bullets: 100, rankPoints: 40, jailSeconds: { min: 60, max: 180 } },
} as const;

/** [START] Bedachte bedrijven. `swing` is de grootste koersbeweging per uur, in basispunten. */
export const STOCKS = [
  { id: "kade", name: "Kadewerk", start: 120, swing: 150 },
  { id: "zout", name: "Zoutman Transport", start: 340, swing: 250 },
  { id: "lamp", name: "Lamplicht Energie", start: 85, swing: 400 },
  { id: "brouw", name: "Brouwerij De Boei", start: 210, swing: 200 },
  { id: "staalwerk", name: "Staalwerk Noord", start: 560, swing: 300 },
  { id: "vonktech", name: "VonkTech", start: 1_500, swing: 700 },
] as const;
export const EXCHANGE = {
  /** Kosten bij kopen en bij verkopen. Zo is handelen op toeval nooit gratis geld. */
  feeBp: 100, // [START]
  /** Onder deze koers gaat het bedrijf failliet: aandelen worden waardeloos en er komt een nieuw bedrijf. */
  bankruptBelow: 10, // [START]
  maxShares: 1_000_000, // [START]
  historyHours: 72,
} as const;

export const MARKET = { feeBp: 200, maxListings: 10, maxPrice: 1_000_000_000_000n, days: 7 } as const; // [START]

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

const BOT_FIRST = [
  "Arie", "Bennie", "Carlo", "Dries", "Evert", "Frenkie", "Gijs", "Hennie", "Ivo", "Joop", "Karel", "Loes", "Manus", "Nel", "Otto", "Piet",
  "Quinten", "Ria", "Sien", "Teun", "Ursula", "Vera", "Wout", "Xander", "Yvonne", "Zeger", "Brigitta", "Donny", "Fenna", "Guus", "Hilda", "Jelle",
];
const BOT_LAST = [
  "Anker", "Bajes", "Centen", "Dolk", "Eelt", "Fuik", "Goud", "Haak", "IJzer", "Jas", "Kade", "Lont", "Mist", "Nacht", "Oester", "Pakhuis", "Roest", "Sluis", "Touw", "Vonk",
];
/** 160 vaste combinaties, zoals Arie_Anker. Altijd dezelfde, dus bots houden hun naam. */
const BOT_EXTRA = Array.from({ length: 160 }, (_, i) => `${BOT_FIRST[i % 32]}_${BOT_LAST[((i % 32) * 7 + Math.floor(i / 32) * 3) % 20]}`);

/** Computerspelers. Ze spelen via dezelfde regels als echte spelers. */
export const BOTS = {
  /** Bots laten ruimte over, zodat een speler altijd kan instappen. */
  freeSpots: 14, // [START] per land
  maxSpots: 4, // [START]
  maxLands: 3, // [START]
  maxCasinoObjects: 4, // [START] per land
  spotAttackOneIn: 40, // [START]
  landRobOneIn: 120, // [START]
  /** Bots kopen pas na deze tijd van de marktplaats. Zo krijgen spelers de eerste keus. */
  marketMinutes: 90, // [START]
  maxSameListings: 8, // [START]
  /** Elke ronde van de worker (15 s) doet een bot met kans 1 op `oneIn` iets. */
  oneIn: 40, // [START] gemiddeld elke 10 minuten
  depositOneIn: 4, // [START]
  transferOneIn: 25, // [START]
  /** Zeldzaam, anders komt geen bot hogerop. */
  murderOneIn: 25, // [START]
  /** [START] Families van bots, elk met `perFamily` leden. De andere bots spelen alleen. */
  families: [
    "De Kadebroeders", "Huis Noorderkade", "De Zwarte Zwanen", "Clan van de Sluis", "De Vijf Bruggen",
    "Familie Vonk", "De Nachtploeg", "Huis Pakhuis Zuid", "De IJzeren Hand", "Clan Oosterdok",
  ],
  perFamily: 12,
  /** Een naam erbij is een bot erbij. */
  names: [
    "Rooie_Sjaak", "Tante_Bep", "KadeKees", "Lange_Leo", "Nachtuil", "DeSlager", "Mickey_M", "Zwarte_Riet",
    "Knakenboer", "Dokter_D", "Stille_Willem", "Fikkie", "La_Rubia", "Bolle_Jan", "Pietje_Precies", "Havenrat",
    "Koude_Kees", "Madame_Zee", "Gouden_Ko", "Spijker", "Oom_Toon", "Viktor_K", "Scheepje", "DeNotaris",
    "Luie_Lou", "Mira_Mes", "Kleine_Cor", "Jimmy_Zes", "RattenRob", "Bella_B", "Schele_Hans", "Tik_Tak",
    "DeBoekhouder", "Natte_Nico", "Sigaren_Sam", "Dolle_Dirk", "Rosa_Rook", "Mank_Mo", "BlauweBram", "Zus_Zwart",
    ...BOT_EXTRA,
  ],
} as const;

/** Periodieke taken, in seconden. */
export const JOBS = {
  referralRewards: 5 * MINUTE,
  economySnapshot: HOUR,
  families: HOUR,
  bulletFactory: 5 * MINUTE,
  lottery: 24 * HOUR,
  staleGames: 15 * MINUTE,
  exchange: HOUR,
  cleanup: 24 * HOUR,
} as const;
