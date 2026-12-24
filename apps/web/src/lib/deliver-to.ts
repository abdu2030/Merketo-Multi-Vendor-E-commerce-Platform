import { isCountry } from "./places";

export const COUNTRY_COOKIE = "deliver-to";
const USUAL_COUNTRY = "US";
const ONE_YEAR = 365 * 24 * 60 * 60;

/** The first of these that is a country we know. */
export function pickCountry(...codes: (string | null | undefined)[]) {
  return codes.find((code): code is string => isCountry(code ?? undefined)) ?? USUAL_COUNTRY;
}

// For browsers that don't keep cookies. The choice then lasts until the page is loaded again.
let inMemory: string | null = null;
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Null until we know. Only for the browser. */
export function readCountry() {
  const saved = document.cookie.match(new RegExp(`(?:^|; )${COUNTRY_COOKIE}=([A-Z]{2})(?:;|$)`))?.[1];

  return isCountry(saved) ? saved : inMemory;
}

export function chooseCountry(code: string) {
  keep(code, `; max-age=${ONE_YEAR}`);
}

/** Where someone seems to be, for a first visit. They can always choose another country. */
export function guessCountry() {
  asking ??= fetch("/deliver-to")
    .then(async (response) => (await response.json()) as { country?: string })
    .catch(() => ({ country: undefined }))
    .then(({ country }) => {
      if (!readCountry()) {
        keep(pickCountry(country), "");
      }
    });
}

function keep(code: string, lifetime: string) {
  inMemory = code;
  document.cookie = `${COUNTRY_COOKIE}=${code}; path=/; samesite=lax${lifetime}`;
  listeners.forEach((listener) => listener());
}

export function onCountryChange(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}
