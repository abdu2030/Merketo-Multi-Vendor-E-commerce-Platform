import { IsString, MaxLength } from "class-validator";

export class SuggestQueryDto {
  @IsString()
  @MaxLength(120)
  q!: string;
}
