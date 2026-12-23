import { Transform } from "class-transformer";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";
import { AddressFieldsDto } from "../../users/dto/address-fields.dto";

/** Everything we need from someone who pays without an account. */
export class CreateVisitorCheckoutDto extends AddressFieldsDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: "Enter a complete email address, such as you@example.com." })
  @MaxLength(254)
  email!: string;

  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  fullName!: string;
}
