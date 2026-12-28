import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayUnique, IsArray, IsInt, IsObject, Max, Min, ValidateNested } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";

/** Hundredths of a percent. Nobody would sell here for less than half of the price, so more is a typing mistake. */
const HIGHEST_BASIS_POINTS = 5_000;

export class CategoryFeeDto {
  @IsCuid()
  categoryId!: string;

  @IsInt()
  @Min(0)
  @Max(HIGHEST_BASIS_POINTS)
  basisPoints!: number;
}

export class FeesDto {
  /** The usual fee, for every category that isn't in the list. */
  @IsInt()
  @Min(0)
  @Max(HIGHEST_BASIS_POINTS)
  basisPoints!: number;

  @IsArray()
  @ArrayMaxSize(1_000)
  @ArrayUnique((fee: CategoryFeeDto) => fee?.categoryId, { message: "Each category can have only one fee." })
  @ValidateNested({ each: true })
  @Type(() => CategoryFeeDto)
  categories!: CategoryFeeDto[];
}

/** All fees, which replace the ones before. */
export class UpdateFeesDto {
  /** The fees as they were when the administrator opened them. */
  @IsObject()
  @ValidateNested()
  @Type(() => FeesDto)
  from!: FeesDto;

  @IsObject()
  @ValidateNested()
  @Type(() => FeesDto)
  to!: FeesDto;
}
