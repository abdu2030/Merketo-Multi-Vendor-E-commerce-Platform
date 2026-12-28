import { Transform } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { ARRIVAL_LIMITS } from "../../delivery/delivery";
import { DeliverToQueryDto } from "../../delivery/dto/deliver-to-query.dto";
import { MOST_CHOICES } from "../product-filters";

export const productSortOptions = [
  "newest",
  "oldest",
  "price_asc",
  "price_desc",
  "rating_desc",
  "relevance"
] as const;

const MOST_ON_A_PAGE = 60;
const LAST_PAGE = 10_000;
/** The largest number that the database keeps as a price. */
const HIGHEST_PRICE_CENTS = 2_147_483_647;

export type ProductSort = (typeof productSortOptions)[number];

export class ListProductsQueryDto extends DeliverToQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  /** Only these products, with commas between them. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.split(",") : value))
  @IsArray()
  @ArrayMaxSize(MOST_ON_A_PAGE)
  @IsCuid({ each: true })
  ids?: string[];

  @IsOptional()
  @IsCuid()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  categorySlug?: string;

  @IsOptional()
  @IsCuid()
  storeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  storeSlug?: string;

  /** Any of these stalls, by the names in their web addresses. */
  @IsOptional()
  @Transform(({ value }) => toOptionalList(value))
  @ArrayMaxSize(MOST_CHOICES)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  stalls?: string[];

  /** Any of these colours. With a size as well, one option has to have both. */
  @IsOptional()
  @Transform(({ value }) => toOptionalList(value))
  @ArrayMaxSize(MOST_CHOICES)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  colours?: string[];

  @IsOptional()
  @Transform(({ value }) => toOptionalList(value))
  @ArrayMaxSize(MOST_CHOICES)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  sizes?: string[];

  /** Only what gets to the country in `deliverTo` within so many days. */
  @IsOptional()
  @Transform(({ value }) => toOptionalNumber(value))
  @IsIn(ARRIVAL_LIMITS)
  arrivesWithin?: number;

  /** Also list the stalls, colours, sizes and delivery times there are to choose from. */
  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  withChoices?: boolean;

  @IsOptional()
  @Transform(({ value }) => atMost(HIGHEST_PRICE_CENTS, toOptionalNumber(value)))
  @IsInt()
  @Min(0)
  minPriceCents?: number;

  @IsOptional()
  @Transform(({ value }) => atMost(HIGHEST_PRICE_CENTS, toOptionalNumber(value)))
  @IsInt()
  @Min(0)
  maxPriceCents?: number;

  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  inStock?: boolean;

  /** Only what costs less than usual right now. */
  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  sale?: boolean;

  @IsOptional()
  @IsIn(productSortOptions)
  sort: ProductSort = "newest";

  @IsOptional()
  @Transform(({ value }) => atMost(LAST_PAGE, toOptionalNumber(value)))
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Transform(({ value }) => toOptionalNumber(value))
  @IsInt()
  @Min(1)
  @Max(MOST_ON_A_PAGE)
  limit = 12;
}

/** An address holds one value as text, and several as a list. */
function toOptionalList(value: unknown) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  return Array.isArray(value) ? value : [value];
}

/** Nobody means a number this large, and the database can't keep it. The largest one that it can gives the same answer. */
function atMost(most: number, value: number | undefined) {
  return value === undefined ? undefined : Math.min(value, most);
}

function toOptionalNumber(value: unknown) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  return Number(value);
}

function toOptionalBoolean(value: unknown) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (value === "true") {
    return true;
  }

  if (value === "false") {
    return false;
  }

  return value;
}