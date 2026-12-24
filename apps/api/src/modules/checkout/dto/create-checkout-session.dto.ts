import { Type } from "class-transformer";
import { IsOptional, ValidateNested } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { ExpectedPaymentDto } from "./expected-payment.dto";

export class CreateCheckoutSessionDto {
  @IsCuid()
  addressId!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ExpectedPaymentDto)
  expected?: ExpectedPaymentDto;
}