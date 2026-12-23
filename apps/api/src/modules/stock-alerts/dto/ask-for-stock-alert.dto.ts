import { Transform } from "class-transformer";
import { IsEmail, IsOptional, MaxLength } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";

export class AskForStockAlertDto {
  @IsCuid()
  productId!: string;

  /** The colour, size or other choice that is sold out. */
  @IsOptional()
  @IsCuid()
  variantId?: string;

  @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
