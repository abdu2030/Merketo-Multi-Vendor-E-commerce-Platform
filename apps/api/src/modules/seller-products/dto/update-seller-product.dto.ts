import { ProductStatus } from "@prisma/client";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested
} from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { CURRENCY_CODE, HIGHEST_PRICE_CENTS, LONGEST_DESCRIPTION, LONGEST_TITLE, MOST_IN_STOCK, PRICE_TOO_HIGH, TOO_MANY_IN_STOCK } from "./product-limits";
import { ProductVariantInputDto } from "./product-variant-input.dto";

/** Every field can be left out. A draft can also be unfinished, so the service checks what it needs before anyone else sees it. */
export class UpdateSellerProductDto {
  @IsOptional()
  @IsCuid()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @Length(1, LONGEST_TITLE, { message: `Give it a name of up to ${LONGEST_TITLE} characters.` })
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(LONGEST_DESCRIPTION, { message: `Keep the description under ${LONGEST_DESCRIPTION} characters.` })
  description?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(HIGHEST_PRICE_CENTS, { message: PRICE_TOO_HIGH })
  priceCents?: number;

  @IsOptional()
  @IsString()
  @Matches(CURRENCY_CODE, { message: "Use a currency code of three letters, such as USD." })
  currency?: string;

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

  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;

  /** What the seller's page says it is now. If that isn't true any more, nothing is saved. */
  @IsOptional()
  @IsEnum(ProductStatus)
  statusSeen?: ProductStatus;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  tags?: string[];

  /** The photos in the order that shoppers see them. The ones that aren't named here come after them. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsCuid({ each: true })
  photoOrder?: string[];

  /** Photos to take away for good. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsCuid({ each: true })
  removedPhotoIds?: string[];

  /** What a buyer chooses, such as a colour and a size. Send an empty list, with no variants, to remove them. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsString({ each: true })
  @Length(1, 30, { each: true })
  optionNames?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProductVariantInputDto)
  variants?: ProductVariantInputDto[];
}