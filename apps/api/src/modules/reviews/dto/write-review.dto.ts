import { ReviewFit } from "@prisma/client";
import { ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsInt, IsOptional, Matches, Max, Min } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { IsOptionalText, IsText, NO_LINKS, WITHOUT_LINKS } from "../../../common/validation/is-text.decorator";
import { PhotoDto } from "../../../common/validation/photo.dto";

const STARS = "Choose 1 to 5 stars.";

export class WriteReviewDto {
  /** The thing in the order that it is about. */
  @IsCuid()
  itemId!: string;

  @IsInt({ message: STARS })
  @Min(1, { message: STARS })
  @Max(5, { message: STARS })
  rating!: number;

  @IsText(10, 1000, "Write 10 to 1,000 characters.")
  @Matches(WITHOUT_LINKS, { message: NO_LINKS })
  comment!: string;

  @IsOptional()
  @IsEnum(ReviewFit, { message: "Choose how it fits." })
  fit?: ReviewFit;

  @IsOptionalText(20, "Keep it to 20 characters or fewer, such as 42 or M.")
  @Matches(WITHOUT_LINKS, { message: NO_LINKS })
  usualSize?: string;

  /** From the photos that were uploaded for this thing. */
  @IsArray()
  @ArrayMaxSize(4, { message: "Add up to 4 photos." })
  @ArrayUnique()
  @IsCuid({ each: true })
  photoIds!: string[];
}

export class ReviewPhotoDto extends PhotoDto {
  @IsCuid()
  itemId!: string;
}
