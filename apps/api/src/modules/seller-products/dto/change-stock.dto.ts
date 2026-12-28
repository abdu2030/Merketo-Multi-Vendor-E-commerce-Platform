import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, Max, Min, ValidateNested } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { MOST_IN_STOCK, TOO_MANY_IN_STOCK } from "./product-limits";

const WHOLE_NUMBER = "Enter how many you have, as a whole number.";

export class StockChangeDto {
  @IsCuid()
  productId!: string;

  /** Which choice, for a product with sizes, colours or other options. */
  @IsOptional()
  @IsCuid()
  variantId?: string;

  /** How many there were when the seller typed the new number. */
  @IsInt()
  @Min(0)
  seen!: number;

  @IsInt({ message: WHOLE_NUMBER })
  @Min(0, { message: WHOLE_NUMBER })
  @Max(MOST_IN_STOCK, { message: TOO_MANY_IN_STOCK })
  stockQuantity!: number;
}

export class ChangeStockDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500, { message: "Change up to 500 numbers at a time." })
  @ValidateNested({ each: true })
  @Type(() => StockChangeDto)
  changes!: StockChangeDto[];
}
