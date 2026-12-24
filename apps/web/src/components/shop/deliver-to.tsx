"use client";

import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { chooseCountry, guessCountry, onCountryChange, readCountry } from "@/lib/deliver-to";
import { countryCodes, placeName } from "@/lib/places";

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

/** Looks like a link, and opens the list of countries. Prices and dates on the page follow the choice. */
export function DeliverTo({ className = "", country }: { className?: string; country: string }) {
  const router = useRouter();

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
      <CountryOptions />
    </select>
  );
}

export function CountryOptions() {
  return countryCodes.map((code) => (
    <option className="bg-paper text-ink" key={code} value={code}>
      {placeName(code)}
    </option>
  ));
}
