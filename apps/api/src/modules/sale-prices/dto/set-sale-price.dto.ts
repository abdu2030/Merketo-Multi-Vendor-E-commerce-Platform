import { IsInt, IsOptional, Matches, Max, Min } from "class-validator";
import { HIGHEST_PRICE_CENTS, PRICE_TOO_HIGH } from "../../seller-products/dto/product-limits";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class SetSalePriceDto {
  /** For a product with options, the price of the cheapest choice. */
  @IsInt({ message: "Enter the sale price, such as 15.00." })
  @Min(1, { message: "Enter the sale price, such as 15.00." })
  @Max(HIGHEST_PRICE_CENTS, { message: PRICE_TOO_HIGH })
  priceCents!: number;

  /** A day such as "2026-12-28". Left out or null to start right away. It says nothing for a sale that goes on already. */
  @IsOptional()
  @Matches(DAY, { message: "Choose the first day." })
  startsOn?: string | null;

  /** The last day of the sale. */
  @Matches(DAY, { message: "Choose the last day." })
  endsOn!: string;
}
