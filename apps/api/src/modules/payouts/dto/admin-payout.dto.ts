import { IsIn, IsISO8601, IsOptional, Matches } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { IsOptionalText, IsText, NO_LINKS, WITHOUT_LINKS } from "../../../common/validation/is-text.decorator";
import { PageQueryDto } from "../../stalls/dto/page-query.dto";

export class ListPayoutsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(["sent"])
  show?: "sent";
}

class SeenPayoutDto {
  /** When the payout last changed, as the page showed it. An old page can't undo what someone else did since. */
  @IsISO8601({ strict: true })
  updatedAt!: string;
}

export class PayoutSentDto extends SeenPayoutDto {
  /** The details that were on the page, because the seller can change them while the money is being sent. */
  @IsCuid()
  accountId!: string;

  @IsOptionalText(100, "Use 100 characters or fewer for the reference.")
  reference?: string;
}

export class PayoutFailedDto extends SeenPayoutDto {
  /** For the seller to read. */
  @IsText(5, 300, "Tell the seller why, in 5 to 300 characters.")
  @Matches(WITHOUT_LINKS, { message: NO_LINKS })
  reason!: string;
}
