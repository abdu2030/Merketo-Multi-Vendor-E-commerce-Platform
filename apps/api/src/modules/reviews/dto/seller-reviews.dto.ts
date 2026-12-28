import { IsIn, IsOptional, Matches } from "class-validator";
import { IsText, NO_LINKS, WITHOUT_LINKS } from "../../../common/validation/is-text.decorator";
import { PageQueryDto } from "../../stalls/dto/page-query.dto";

export class ListSellerReviewsDto extends PageQueryDto {
  @IsOptional()
  @IsIn(["unanswered"])
  show?: "unanswered";
}

export class ReplyDto {
  @IsText(5, 600, "Write 5 to 600 characters.")
  @Matches(WITHOUT_LINKS, { message: NO_LINKS })
  text!: string;
}
