import { ArrayMaxSize, ArrayMinSize, IsArray } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";

export class SaveProductsDto {
  /** The latest first. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsCuid({ each: true })
  productIds!: string[];
}
