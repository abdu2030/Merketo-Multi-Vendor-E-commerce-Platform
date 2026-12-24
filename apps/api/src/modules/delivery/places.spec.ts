import { readFileSync } from "fs";
import path from "path";
import { allCountries, deliveryPlaces, findCountry } from "./places";

describe("countries", () => {
  it("are the same in the API and on the website", () => {
    const files = [path.join(__dirname, "countries.ts"), path.resolve(__dirname, "../../../../web/src/lib/countries.ts")];
    const [ours, theirs] = files.map((file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n"));

    expect(theirs).toBe(ours);
  });

  it("are found by code, by name, and by what people typed before there was a list", () => {
    for (const text of ["ET", "et", " Ethiopia ", "ethiopia"]) {
      expect(findCountry(text)).toEqual({ code: "ET", name: "Ethiopia", continent: "africa" });
    }

    const typed = { "U.S.A.": "US", "Scotland": "GB", "Viet Nam": "VN", "Republic of Korea": "KR", "cote d'ivoire": "CI", "Côte d’Ivoire": "CI", "The  Bahamas": "BS", "St. Lucia": "LC", "Trinidad & Tobago": "TT", "Guinea Bissau": "GW", "Guinea": "GN", "DR Congo": "CD", "Congo": "CG", "st": "ST" };

    expect(Object.keys(typed).map((text) => findCountry(text)?.code)).toEqual(Object.values(typed));

    for (const text of ["", "Atlantis", "constructor", null, undefined, 7]) {
      expect(findCountry(text)).toBeNull();
    }
  });

  it("each have a code and a name of their own", () => {
    expect(new Set(deliveryPlaces).size).toBe(deliveryPlaces.length);

    for (const country of allCountries) {
      expect([findCountry(country.code), findCountry(country.name)]).toEqual([country, country]);
    }
  });
});
