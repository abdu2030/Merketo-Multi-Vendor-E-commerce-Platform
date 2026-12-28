import { Transform, Type } from "class-transformer";
import { IsEmail, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";
import { IsFullName } from "../../../common/validation/is-text.decorator";
import { AddressFieldsDto } from "../../users/dto/address-fields.dto";
import { ExpectedPaymentDto } from "./expected-payment.dto";

/** Everything we need from someone who pays without an account. */
export class CreateVisitorCheckoutDto extends AddressFieldsDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: "Enter a complete email address, such as you@example.com." })
  @MaxLength(254, { message: "Use an email address of 254 characters or fewer." })
  email!: string;

  @IsFullName()
  fullName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  discountCode?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ExpectedPaymentDto)
  expected?: ExpectedPaymentDto;
}
