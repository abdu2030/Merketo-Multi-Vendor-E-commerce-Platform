import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { HIGHEST_PRICE_CENTS, MOST_IN_STOCK, PRICE_TOO_HIGH, TOO_MANY_IN_STOCK } from "./product-limits";

export class ProductVariantInputDto {
  /** One for each of the product's option names, in the same order. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @IsString({ each: true })
  @Length(1, 60, { each: true })
  optionValues!: string[];

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(HIGHEST_PRICE_CENTS, { message: PRICE_TOO_HIGH })
  priceCents!: number;

  /** Leave it out to keep the stock as it is, so that a sale made in the meantime isn't undone. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MOST_IN_STOCK, { message: TOO_MANY_IN_STOCK })
  stockQuantity?: number;

  /** How many there were when the seller typed that number. If some have been sold since, they are asked to look again. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  stockSeen?: number;

  /** One of the product's own photos, or null for none. Leave it out to keep it as it is. */
  @IsOptional()
  @IsCuid()
  imageId?: string | null;

  /** Leave it out to keep it as it is. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sku?: string;
}
