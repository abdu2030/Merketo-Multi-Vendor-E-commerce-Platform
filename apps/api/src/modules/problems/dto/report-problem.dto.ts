import { IsString, Matches, MaxLength } from "class-validator";

export class ReportProblemDto {
  /** What Next.js calls it, such as "/products/[slug]", so that it doesn't say what someone looked at. */
  @IsString()
  @Matches(/^\/[\w\-.[\]()/]{0,119}$/)
  page!: string;

  @IsString()
  @MaxLength(2000)
  message!: string;
}
