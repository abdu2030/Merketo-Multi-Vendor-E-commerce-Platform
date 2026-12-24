import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, Max, Min, ValidateNested } from "class-validator";
import { deliveryPlaces } from "../places";

const MOST_PRICES = 60;
const HIGHEST_PRICE_CENTS = 1_000_000;
const HIGHEST_FREE_FROM_CENTS = 10_000_000;

export class DeliveryRateDto {
  @IsIn(deliveryPlaces, { message: "Choose a country or a part of the world from the list." })
  place!: string;

  @IsInt()
  @Min(0)
  @Max(HIGHEST_PRICE_CENTS)
  priceCents!: number;

  /** Left out or null when delivery is never free. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(HIGHEST_FREE_FROM_CENTS)
  freeFromCents?: number | null;

  @IsInt()
  @Min(0)
  @Max(90)
  minDays!: number;

  @IsInt()
  @Min(0)
  @Max(90)
  maxDays!: number;
}

/** The whole list, which replaces the one before. */
export class UpdateDeliveryDto {
  @IsInt()
  @Min(1)
  @Max(30)
  dispatchDays!: number;

  @IsArray()
  @ArrayMaxSize(MOST_PRICES)
  @ArrayUnique((rate: DeliveryRateDto) => rate?.place, { message: "Each place can have only one price." })
  @ValidateNested({ each: true })
  @Type(() => DeliveryRateDto)
  rates!: DeliveryRateDto[];
}
