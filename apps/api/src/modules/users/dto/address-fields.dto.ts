import { IsOptionalPhone, IsOptionalText, IsText } from "../../../common/validation/is-text.decorator";
import { IsCountry } from "../../delivery/dto/is-country.decorator";

/** Where to deliver. An address saved in an account has a name of its own as well. */
export class AddressFieldsDto {
  @IsText(5, 120, "Enter your address, in 5 to 120 characters.")
  line1!: string;

  @IsOptionalText(120, "Use 120 characters or fewer here.")
  line2?: string;

  @IsText(2, 80, "Enter your city, in 2 to 80 characters.")
  city!: string;

  @IsOptionalText(80, "Use 80 characters or fewer here.")
  state?: string;

  /** Stalls set their delivery prices by country, so it has to be one we know. */
  @IsCountry("name")
  country!: string;

  @IsOptionalText(20, "Use 20 characters or fewer here.")
  postalCode?: string;

  /** For the courier. */
  @IsOptionalPhone("Enter the whole phone number, with 7 to 15 digits and no letters.")
  phone?: string;
}
