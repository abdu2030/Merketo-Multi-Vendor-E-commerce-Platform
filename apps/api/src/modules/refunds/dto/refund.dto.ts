import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsEnum, IsIn, IsInt, Matches, Min, ValidateNested } from "class-validator";
import { OrderStatus } from "@prisma/client";
import { IsCuid } from "../../../common/validation/cuid";
import { IsText } from "../../../common/validation/is-text.decorator";

const WHOLE_CENTS = "Enter an amount of money, such as 12.50.";

export class CancelOrderDto {
  /** Every stall sends its own parcel, so each is cancelled on its own. */
  @IsCuid()
  storeId!: string;

  /** What the page said the buyer gets back. */
  @IsInt({ message: WHOLE_CENTS })
  @Min(0, { message: WHOLE_CENTS })
  amountCents!: number;
}

export class RefundItemDto {
  @IsCuid()
  itemId!: string;

  /** Where the page said it was. What happens to it depends on whether it was sent. */
  @IsEnum(OrderStatus)
  status!: OrderStatus;

  @IsInt({ message: WHOLE_CENTS })
  @Min(0, { message: WHOLE_CENTS })
  amountCents!: number;
}

export class GiveBackDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RefundItemDto)
  items!: RefundItemDto[];

  @IsInt({ message: WHOLE_CENTS })
  @Min(0, { message: WHOLE_CENTS })
  deliveryCents!: number;

  /** What the page said is left to give back. */
  @IsInt()
  @Min(0)
  leftCents!: number;

  // The buyer reads it in an email, where many mail apps turn a web address into a link.
  @IsText(5, 300, "Tell the buyer why, in 5 to 300 characters.")
  @Matches(/^(?!.*(?:\/\/|[\\@]|\.\p{L}{2}))/su, { message: "Leave out web and email addresses." })
  reason!: string;
}

export class AdminGiveBackDto extends GiveBackDto {
  @IsCuid()
  storeId!: string;
}

export class SettleRefundDto {
  /** Send it once more, or note that the buyer got the money in some other way. */
  @IsIn(["AGAIN", "ANOTHER_WAY"])
  how!: "AGAIN" | "ANOTHER_WAY";
}
