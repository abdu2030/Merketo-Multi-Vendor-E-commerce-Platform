import { IsOptional, IsString, MaxLength } from "class-validator";

export class CartDiscountQueryDto {
  /** As someone typed it. */
  @IsString()
  @MaxLength(100)
  code!: string;

  /** The same as when asking for delivery prices. Left out as long as nobody has said where the order goes. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  deliverTo?: string;
}
