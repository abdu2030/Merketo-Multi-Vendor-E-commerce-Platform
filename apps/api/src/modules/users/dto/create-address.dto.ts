import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { AddressFieldsDto } from "./address-fields.dto";

export class CreateAddressDto extends AddressFieldsDto {
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  label!: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
