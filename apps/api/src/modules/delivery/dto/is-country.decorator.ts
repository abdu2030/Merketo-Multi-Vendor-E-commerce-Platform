import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { IsIn } from "class-validator";
import { allCountries, findCountry } from "../places";

/** Accepts a country's code or its name. After that, the field always holds the one asked for here. */
export function IsCountry(keep: "code" | "name") {
  return applyDecorators(
    Transform(({ value }) => findCountry(value)?.[keep] ?? value),
    IsIn(allCountries.map((country) => country[keep]), { message: "Choose a country from the list." })
  );
}
