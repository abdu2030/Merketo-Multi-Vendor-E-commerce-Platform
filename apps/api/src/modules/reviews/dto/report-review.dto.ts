import { ReportReason } from "@prisma/client";
import { IsEnum, IsIn, IsOptional, ValidateIf } from "class-validator";
import { IsOptionalText, IsText } from "../../../common/validation/is-text.decorator";
import { PageQueryDto } from "../../stalls/dto/page-query.dto";

export class ReportReviewDto {
  @IsEnum(ReportReason, { message: "Choose what is wrong with it." })
  reason!: ReportReason;

  @IsOptionalText(500, "Keep it to 500 characters or fewer.")
  note?: string;
}

export class ListReportedReviewsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(["taken-down"])
  show?: "taken-down";
}

export const REVIEW_DECISIONS = ["KEEP", "TAKE_DOWN", "REMOVE_REPLY", "PUT_BACK"] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export class DecideReviewDto {
  @IsIn(REVIEW_DECISIONS)
  decision!: ReviewDecision;

  /** For the buyer or the stall whose words go away. */
  @ValidateIf(({ decision }: DecideReviewDto) => decision === "TAKE_DOWN" || decision === "REMOVE_REPLY")
  @IsText(5, 600, "Write 5 to 600 characters.")
  reason?: string;
}
