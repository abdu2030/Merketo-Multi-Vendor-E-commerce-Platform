import { IsCuid } from "../../../common/validation/cuid";
import { IsText } from "../../../common/validation/is-text.decorator";
import { LONGEST_TITLE } from "./product-limits";

export class StartDraftDto {
  @IsText(3, LONGEST_TITLE, `Give it a name of 3 to ${LONGEST_TITLE} characters.`)
  title!: string;

  @IsCuid({ message: "Choose a category." })
  categoryId!: string;
}
