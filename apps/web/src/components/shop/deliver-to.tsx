"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { chooseCountry, guessCountry, onCountryChange, readCountry } from "@/lib/deliver-to";

/** The country to deliver to. Null for a moment on a first visit, while we find out. */
export function useDeliverTo() {
  const country = useSyncExternalStore(onCountryChange, readCountry, () => null);

  useEffect(() => {
    if (!country) {
      guessCountry();
    }
  }, [country]);

  return country;
}

/**
 * Looks like a link, and opens the list of countries. Prices and dates on the page follow the choice.
 * A page made on the server gives the name of the country too, so that the browser starts with the same word.
 */
export function DeliverTo({ className = "", country, name }: { className?: string; country: string; name?: string }) {
  const router = useRouter();
  const Countries = useCountryOptions();

  return (
    <select
      aria-label="Deliver to"
      className={`max-w-full cursor-pointer truncate rounded border-0 bg-transparent font-semibold underline underline-offset-4 [field-sizing:content] ${className}`}
      onChange={(event) => {
        chooseCountry(event.target.value);
        router.refresh();
      }}
      value={country}
    >
      {Countries ? <Countries /> : <option className="bg-paper text-ink" value={country}>{name ?? nameInBrowser(country)}</option>}
    </select>
  );
}

type Countries = typeof import("@/components/shop/country-options").CountryOptions;

let loaded: Countries | null = null;

/** The list is on every page and long, so it comes after the page itself. */
function useCountryOptions() {
  const [Options, setOptions] = useState<Countries | null>(() => loaded);

  useEffect(() => {
    let isHere = true;

    import("@/components/shop/country-options").then(
      ({ CountryOptions }) => {
        loaded = CountryOptions;

        if (isHere) {
          setOptions(() => CountryOptions);
        }
      },
      // The page still says which country it is about, and the next page tries again.
      () => undefined
    );

    return () => {
      isHere = false;
    };
  }, []);

  return Options;
}

/** Browsers know the countries as well, though they write a few of them in another way. */
function nameInBrowser(country: string) {
  return new Intl.DisplayNames("en", { type: "region" }).of(country);
}
