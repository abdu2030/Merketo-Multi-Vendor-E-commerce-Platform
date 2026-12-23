import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, Length, MaxLength, Min } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";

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
  @Min(1)
  priceCents!: number;

  /** Leave it out to keep the stock as it is, so that a sale made in the meantime isn't undone. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  stockQuantity?: number;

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
