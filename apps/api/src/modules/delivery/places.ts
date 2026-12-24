import { Continent, continents, countries } from "./countries";

export type Country = { code: string; name: string; continent: Continent };

/** The place a stall uses for every country it hasn't priced in another way. */
export const EVERYWHERE_ELSE = "everywhere-else";

export const allCountries: Country[] = Object.entries(countries).flatMap(([continent, names]) =>
  Object.entries(names).map(([code, name]) => ({ code, name, continent: continent as Continent }))
);

export const countryNames = allCountries.map(({ name }) => name);
export const deliveryPlaces = [...allCountries.map(({ code }) => code), ...Object.keys(continents), EVERYWHERE_ELSE];

// People typed their own country until there was a list to choose from, and those addresses are still in use.
const otherNames: Record<string, string[]> = {
  AE: ["UAE"],
  BA: ["Bosnia"],
  BN: ["Brunei Darussalam"],
  BO: ["Plurinational State of Bolivia"],
  BR: ["Brasil"],
  CD: ["Democratic Republic of the Congo", "DR Congo", "DRC", "Congo Kinshasa"],
  CG: ["Republic of the Congo", "Congo Brazzaville"],
  CI: ["Côte d'Ivoire"],
  CN: ["People's Republic of China", "PRC"],
  CV: ["Cabo Verde"],
  CZ: ["Czech Republic"],
  DE: ["Deutschland"],
  ES: ["España"],
  ET: ["Federal Democratic Republic of Ethiopia"],
  GB: ["UK", "Great Britain", "England", "Scotland", "Wales", "Northern Ireland"],
  HK: ["Hong Kong SAR"],
  IE: ["Republic of Ireland", "Éire"],
  IR: ["Islamic Republic of Iran"],
  IT: ["Italia"],
  KG: ["Kyrgyz Republic"],
  KR: ["Republic of Korea", "Korea"],
  LA: ["Lao PDR", "Lao People's Democratic Republic"],
  MD: ["Republic of Moldova"],
  MK: ["Macedonia"],
  MM: ["Burma", "Myanmar (Burma)"],
  MO: ["Macao"],
  NL: ["Holland"],
  PS: ["State of Palestine"],
  RU: ["Russian Federation"],
  SA: ["KSA", "Kingdom of Saudi Arabia"],
  SK: ["Slovak Republic"],
  SY: ["Syrian Arab Republic"],
  SZ: ["Swaziland"],
  TL: ["East Timor"],
  TR: ["Türkiye"],
  TT: ["Trinidad"],
  TZ: ["United Republic of Tanzania"],
  US: ["USA", "United States of America", "America"],
  VA: ["Vatican", "Holy See"],
  VN: ["Viet Nam"]
};

const countriesByName = new Map(
  allCountries.flatMap((country) =>
    [country.code, country.name, ...(otherNames[country.code] ?? [])].map((name) => [simplify(name), country] as const)
  )
);

/** "The Côte d’Ivoire" and "cote d'ivoire" are the same, and so are "St. Lucia" and "Saint Lucia". */
function simplify(name: string) {
  return name
    .normalize("NFD")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[-\s]+/g, " ")
    .replace(/[^\p{L} ]/gu, "")
    .trim()
    .replace(/^the /, "")
    .replace(/^st /, "saint ");
}

/** Finds a country by its code or its name. Null when it isn't one we know. */
export function findCountry(text: unknown): Country | null {
  return (typeof text === "string" && countriesByName.get(simplify(text))) || null;
}
