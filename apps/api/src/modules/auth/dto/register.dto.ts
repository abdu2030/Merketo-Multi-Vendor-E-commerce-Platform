import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { IsFullName } from "../../../common/validation/is-text.decorator";

const strongPasswordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;
const strongPasswordMessage = "password must include uppercase, lowercase, and number characters.";

export class RegisterDto {
  @IsFullName()
  fullName!: string;

  @IsEmail({}, { message: "Enter a complete email address, such as you@example.com." })
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  @Matches(strongPasswordPattern, { message: strongPasswordMessage })
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;
}
