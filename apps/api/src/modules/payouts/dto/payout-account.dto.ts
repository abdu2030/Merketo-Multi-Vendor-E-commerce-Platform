import { Transform } from "class-transformer";
import { IsString, Matches, MaxLength } from "class-validator";
import { IsText, NO_LINKS, WITHOUT_LINKS } from "../../../common/validation/is-text.decorator";

export class PayoutAccountDto {
  @IsText(2, 80, "Enter the name of your bank or mobile money service, in 2 to 80 characters.")
  @Matches(WITHOUT_LINKS, { message: NO_LINKS })
  bank!: string;

  @IsText(2, 100, "Enter the name on the account, in 2 to 100 characters.")
  holder!: string;

  /** Banks and phone companies all have their own way to write one, so only its shape has to make sense. */
  @Transform(({ value }) => (typeof value === "string" ? value.normalize("NFKC").replace(/\p{Cf}/gu, "").trim() : value))
  @Matches(/^\+?[A-Za-z0-9](?:[ -]?[A-Za-z0-9]){4,33}$/, { message: "Enter the account number or phone number, with 5 to 34 letters and digits." })
  number!: string;

  /** Someone who finds a computer that is still signed in can't send the money to themselves. */
  @IsString()
  @MaxLength(128)
  password!: string;
}
