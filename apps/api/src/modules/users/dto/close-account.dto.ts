import { IsString, MaxLength } from "class-validator";

export class CloseAccountDto {
  /** Someone who finds a computer that is still signed in can't close the account. */
  @IsString()
  @MaxLength(128)
  password!: string;
}
