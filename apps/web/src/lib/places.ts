import { continents, countries } from "./countries";
import { USUAL_COUNTRY } from "./deliver-to";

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

/** The first of these that is a country we know. */
export function pickCountry(...codes: (string | null | undefined)[]) {
  return codes.find((code) => code && countryCodes.includes(code)) ?? USUAL_COUNTRY;
}
