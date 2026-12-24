import { ReturnReason, ReturnStatus } from "@prisma/client";
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEnum, IsIn, IsInt, IsString, Matches, MaxLength, Min, ValidateNested } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { IsOptionalText, IsOptionalTextWithoutLinks, IsText, WITHOUT_LINKS } from "../../../common/validation/is-text.decorator";

const NO_LINKS = "Leave out web and email addresses, and put a space after each full stop.";

export class ReturnItemDto {
  @IsCuid()
  itemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class AskForReturnDto {
  /** Every stall takes back its own things, so each gets its own return. */
  @IsCuid()
  storeId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ReturnItemDto)
  items!: ReturnItemDto[];

  @IsEnum(ReturnReason, { message: "Choose why you’re returning it." })
  reason!: ReturnReason;

  @IsOptionalText(600, "Keep it to 600 characters or fewer.")
  @Matches(WITHOUT_LINKS, { message: NO_LINKS })
  note?: string;

  /** From the photos that were uploaded for this order. */
  @IsArray()
  @ArrayMaxSize(4, { message: "Add up to 4 photos." })
  @ArrayUnique()
  @IsCuid({ each: true })
  photoIds!: string[];

  /** What the page said the buyer gets back. */
  @IsInt()
  @Min(1)
  amountCents!: number;
}

export class SendBackDto {
  @IsOptionalTextWithoutLinks(60, "Enter the courier’s name in 60 characters or fewer, without a web address.")
  courier?: string;

  @IsOptionalTextWithoutLinks(80, "Enter only the tracking number, in 80 characters or fewer.")
  trackingNumber?: string;
}

export class AskForHelpDto {
  @IsText(5, 600, "Tell us what happened, in 5 to 600 characters.")
  note!: string;
}

export class AnswerReturnDto {
  @IsIn(["SEND_BACK", "REFUSE"])
  how!: "SEND_BACK" | "REFUSE";

  /** Where the page said it was, because the buyer can send it or keep it at the same moment. */
  @IsEnum(ReturnStatus)
  status!: ReturnStatus;

  /** Where to send it, or why not. */
  @IsText(5, 600, "Write 5 to 600 characters.")
  @Matches(WITHOUT_LINKS, { message: NO_LINKS })
  text!: string;
}

export class ReturnPhotoDto {
  /** Only the photo itself. We never fetch an address that a buyer gives us. */
  @IsString()
  @MaxLength(8_000_000)
  @Matches(/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i, { message: "Choose a PNG, JPG, WEBP or GIF photo." })
  file!: string;
}
