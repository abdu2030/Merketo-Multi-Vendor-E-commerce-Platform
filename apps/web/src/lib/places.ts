import { continents, countries } from "./countries";

/** What a stall charges in every country it hasn't priced in another way. */
export const EVERYWHERE_ELSE = "everywhere-else";

const names: Record<string, string> = { ...Object.assign({}, ...Object.values(countries)), ...continents, [EVERYWHERE_ELSE]: "Everywhere else" };

export const countryCodes = Object.values(countries)
  .flatMap((group) => Object.keys(group))
  .sort((a, b) => names[a].localeCompare(names[b], "en"));

export const partsOfTheWorld = [EVERYWHERE_ELSE, ...Object.keys(continents)];

/** The name of a country, a continent or "everywhere else". */
export function placeName(place: string) {
  return names[place] ?? place;
}

/** Saved addresses hold the name of a country. Empty for one that isn't on our list. */
export function countryCodeOf(country: string) {
  return countryCodes.find((code) => code === country || names[code] === country) ?? "";
}

export function isCountry(code: string | undefined): code is string {
  return Boolean(code && countryCodes.includes(code));
}
