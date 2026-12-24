import { OrderStatus } from "@prisma/client";
import { Type } from "class-transformer";
import { IsEnum, IsIn, IsInt, IsOptional, Max, Min } from "class-validator";
import { IsOptionalText } from "../../../common/validation/is-text.decorator";

export class ListAdminOrdersQueryDto {
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  /** Only orders with a refund that didn't get through. */
  @IsOptional()
  @IsIn(["stuck"])
  refunds?: "stuck";

  /** Only orders with a return that waits for the marketplace. */
  @IsOptional()
  @IsIn(["waiting"])
  returns?: "waiting";

  /** Part of an order number, a name or an email address. */
  @IsOptionalText(100, "Search with 100 characters or fewer.")
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;
}
