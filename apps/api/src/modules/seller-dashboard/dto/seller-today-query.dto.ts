import { IsOptional, IsString, MaxLength } from "class-validator";

export class SellerTodayQueryDto {
  /** Where the seller's days begin and end, such as "Africa/Addis_Ababa". */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string;
}
