import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { IsCountry } from "../../delivery/dto/is-country.decorator";

/** Where to deliver. An address saved in an account has a name of its own as well. */
export class AddressFieldsDto {
  @IsString()
  @MinLength(5)
  @MaxLength(120)
  line1!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  line2?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  city!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  state?: string;

  /** Stalls set their delivery prices by country, so it has to be one we know. */
  @IsCountry("name")
  country!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;
}
