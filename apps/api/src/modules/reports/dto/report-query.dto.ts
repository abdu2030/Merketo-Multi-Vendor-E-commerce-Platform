import { IsOptional, IsString, MaxLength } from "class-validator";
import { IsDay } from "../../../common/validation/is-day.decorator";

export class ReportQueryDto {
  /** The first day, such as "2026-12-01". */
  @IsDay("Choose the first day.")
  from!: string;

  /** The last day, which counts as well. */
  @IsDay("Choose the last day.")
  to!: string;

  /** Where the days begin and end, such as "Africa/Addis_Ababa". */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string;
}
