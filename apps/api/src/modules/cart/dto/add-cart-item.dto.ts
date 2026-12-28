import { Type } from "class-transformer";
import { IsInt, IsOptional, Max, Min } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";

export class AddCartItemDto {
  @IsCuid()
  productId!: string;

  /** Which option the buyer chose, when the product has any. */
  @IsOptional()
  @IsCuid()
  variantId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;
}