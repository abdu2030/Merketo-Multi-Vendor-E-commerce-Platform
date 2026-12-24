import { Type } from "class-transformer";
import { IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { ExpectedPaymentDto } from "./expected-payment.dto";

export class CreateCheckoutSessionDto {
  @IsCuid()
  addressId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  discountCode?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ExpectedPaymentDto)
  expected?: ExpectedPaymentDto;
}