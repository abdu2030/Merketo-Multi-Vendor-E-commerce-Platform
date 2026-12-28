import { OrderStatus } from "@prisma/client";
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEnum } from "class-validator";
import { IsCuid } from "../../../common/validation/cuid";
import { IsOptionalTextWithoutLinks } from "../../../common/validation/is-text.decorator";

export class UpdateParcelDto {
  /** What goes together. The rest of the order can follow in another parcel. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsCuid({ each: true })
  itemIds!: string[];

  @IsEnum(OrderStatus)
  status!: OrderStatus;

  @IsOptionalTextWithoutLinks(60, "Enter the courier’s name in 60 characters or fewer, without a web address.")
  courier?: string;

  @IsOptionalTextWithoutLinks(80, "Enter only the tracking number, in 80 characters or fewer. We make the link to the courier for you.")
  trackingNumber?: string;
}
