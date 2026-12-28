import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, Matches, Min, ValidateNested } from "class-validator";
import { OrderStatus } from "@prisma/client";
import { IsCuid } from "../../../common/validation/cuid";
import { IsText, WITHOUT_LINKS } from "../../../common/validation/is-text.decorator";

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

export class EndedReturnDto {
  @IsCuid()
  returnId!: string;

  /** What the page said the buyer still waits for in it. */
  @IsInt()
  @Min(0)
  missingCents!: number;

  /** It is back at the stall, and good enough to sell again. */
  @IsBoolean()
  restock!: boolean;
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

  @IsText(5, 300, "Tell the buyer why, in 5 to 300 characters.")
  @Matches(WITHOUT_LINKS, { message: "Leave out web and email addresses." })
  reason!: string;

  /** The return that this money is for. */
  @IsOptional()
  @ValidateNested()
  @Type(() => EndedReturnDto)
  endsReturn?: EndedReturnDto;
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
