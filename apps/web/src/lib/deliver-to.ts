export const COUNTRY_COOKIE = "deliver-to";
export const USUAL_COUNTRY = "US";
const ONE_YEAR = 365 * 24 * 60 * 60;

// For browsers that don't keep cookies. The choice then lasts until the page is loaded again.
let inMemory: string | null = null;
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Null until we know. Only for the browser. */
export function readCountry() {
  return document.cookie.match(new RegExp(`(?:^|; )${COUNTRY_COOKIE}=([A-Z]{2})(?:;|$)`))?.[1] ?? inMemory;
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
        keep(country ?? USUAL_COUNTRY, "");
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
