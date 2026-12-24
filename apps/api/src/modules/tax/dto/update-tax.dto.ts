import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, Max, Min, ValidateNested } from "class-validator";
import { allCountries } from "../../delivery/places";

/** Hundredths of a percent. No country asks for this much, so more is a typing mistake. */
const HIGHEST_BASIS_POINTS = 5_000;

export class TaxRateDto {
  @IsIn(allCountries.map(({ code }) => code), { message: "Choose a country from the list." })
  country!: string;

  /** Hundredths of a percent: 1550 is 15.5%. */
  @IsInt()
  @Min(1)
  @Max(HIGHEST_BASIS_POINTS)
  basisPoints!: number;

  /** Whether the price of delivery is taxed as well. */
  @IsBoolean()
  onDelivery!: boolean;
}

/** The whole list, which replaces the one before. */
export class UpdateTaxDto {
  /** The list as it was when the administrator opened it. */
  @IsArray()
  @ArrayMaxSize(allCountries.length)
  @ValidateNested({ each: true })
  @Type(() => TaxRateDto)
  from!: TaxRateDto[];

  @IsArray()
  @ArrayMaxSize(allCountries.length)
  @ArrayUnique((rate: TaxRateDto) => rate?.country, { message: "Each country can have only one tax." })
  @ValidateNested({ each: true })
  @Type(() => TaxRateDto)
  rates!: TaxRateDto[];
}
