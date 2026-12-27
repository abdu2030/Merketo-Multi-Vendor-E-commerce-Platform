import { countryCodes, placeName } from "@/lib/places";

export function CountryOptions() {
  return countryCodes.map((code) => (
    <option className="bg-paper text-ink" key={code} value={code}>
      {placeName(code)}
    </option>
  ));
}
