import { IsOptional, IsString, MaxLength } from "class-validator";

export class NoteVisitDto {
  /** The site with the link that brought them here, such as "www.google.com". */
  @IsOptional()
  @IsString()
  @MaxLength(253)
  from?: string;
}
