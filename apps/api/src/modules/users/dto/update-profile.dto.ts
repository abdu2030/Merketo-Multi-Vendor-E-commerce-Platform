import { IsFullName, IsOptionalPhone } from "../../../common/validation/is-text.decorator";

/** Everything someone can change about themselves. Leaving the phone number out takes it away. */
export class UpdateProfileDto {
  @IsFullName()
  fullName!: string;

  @IsOptionalPhone("Enter the whole phone number, with 7 to 15 digits and no letters.")
  phone?: string;
}
