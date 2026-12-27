import { IsEmail, MaxLength } from "class-validator";

export class AddToTeamDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
