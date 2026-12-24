import { OrderStatus } from "@prisma/client";
import { IsEnum } from "class-validator";
import { IsOptionalTextWithoutLinks } from "../../../common/validation/is-text.decorator";

export class UpdateSellerOrderFulfillmentDto {
  @IsEnum(OrderStatus)
  status!: OrderStatus;

  @IsOptionalTextWithoutLinks(60, "Enter the courier’s name in 60 characters or fewer, without a web address.")
  courier?: string;

  @IsOptionalTextWithoutLinks(80, "Enter only the tracking number, in 80 characters or fewer. We make the link to the courier for you.")
  trackingNumber?: string;
}
