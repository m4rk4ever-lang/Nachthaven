/**
 * Het menu: weinig hoofdonderdelen, elk met tabbladen. Gedeeld door het spel en de solo-versie.
 * `path` is het adres in het spel. De solo-versie gebruikt hetzelfde zonder streepjes.
 */
export interface MenuPage { path: string; name: string }
export interface MenuSection { name: string; pages: MenuPage[] }

export const MENU: MenuSection[] = [
  { name: "Hoofdkwartier", pages: [{ path: "hoofdkwartier", name: "Hoofdkwartier" }] },
  {
    name: "Misdaad",
    pages: [
      { path: "misdaad", name: "Misdaad" },
      { path: "auto-stelen", name: "Auto stelen" },
      { path: "gijzelen", name: "Gijzelen" },
      { path: "groepsmisdaad", name: "Samen" },
      { path: "pimpen", name: "Pimpen" },
      { path: "gevangenis", name: "Gevangenis" },
    ],
  },
  { name: "Bank", pages: [{ path: "bank", name: "Bank" }] },
  {
    name: "Handel",
    pages: [
      { path: "winkel", name: "Winkel" },
      { path: "garage", name: "Garage" },
      { path: "reizen", name: "Reizen" },
      { path: "smokkelen", name: "Smokkelen" },
      { path: "marktplaats", name: "Marktplaats" },
      { path: "beurs", name: "Beurs" },
    ],
  },
  {
    name: "Bezit",
    pages: [
      { path: "eigendommen", name: "Eigendommen" },
      { path: "plattegrond", name: "Plattegrond" },
      { path: "landowner", name: "Landowner" },
    ],
  },
  {
    name: "Strijd",
    pages: [
      { path: "powerlijst", name: "Powerlijst" },
      { path: "moord", name: "Moord" },
      { path: "premies", name: "Premielijst" },
      { path: "politie", name: "Politie" },
      { path: "kogels", name: "Kogels" },
      { path: "veiligheid", name: "Veiligheid" },
    ],
  },
  {
    name: "Familie",
    pages: [
      { path: "familie", name: "Overzicht" },
      { path: "familie-bank", name: "Familiebank" },
      { path: "familie-bouwen", name: "Bouwen" },
      { path: "familie-oorlog", name: "Oorlog" },
      { path: "familie-forum", name: "Forum" },
      { path: "families", name: "Alle families" },
    ],
  },
  {
    name: "Casino en races",
    pages: [
      { path: "casino", name: "Casino" },
      { path: "races", name: "Races" },
      { path: "handjedruk", name: "Handjedruk" },
      { path: "loterij", name: "Loterij" },
    ],
  },
  {
    name: "Spelers",
    pages: [
      { path: "profiel", name: "Mijn profiel" },
      { path: "vrienden", name: "Vrienden" },
      { path: "uitnodigen", name: "Uitnodigen" },
      { path: "rangen", name: "Rangen" },
    ],
  },
];
