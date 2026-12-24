import { IsBoolean, IsOptional } from "class-validator";
import { IsText } from "../../../common/validation/is-text.decorator";
import { AddressFieldsDto } from "./address-fields.dto";

export class CreateAddressDto extends AddressFieldsDto {
  @IsText(2, 40, "Enter a name for this address, in 2 to 40 characters.")
  label!: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
