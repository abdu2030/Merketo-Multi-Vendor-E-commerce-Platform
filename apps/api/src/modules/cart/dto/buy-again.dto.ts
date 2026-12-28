import { IsOptional, IsString, Length } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";

/** One of these two. The first only works for whoever is signed in and bought it. */
export class BuyAgainDto {
  @IsOptional()
  @IsCuid()
  orderId?: string;

  /** The secret part of the link in a visitor's emails. */
  @IsOptional()
  @IsString()
  @Length(1, 200)
  linkKey?: string;
}
