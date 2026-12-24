import { Transform } from "class-transformer";
import { IsEmail, MaxLength } from "class-validator";

export class SendOrderLinksDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: "Enter a complete email address, such as you@example.com." })
  @MaxLength(254, { message: "Use an email address of 254 characters or fewer." })
  email!: string;
}
