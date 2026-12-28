import { IsISO8601, IsOptional } from "class-validator";

export class ApproveProductDto {
  /** The product's `updatedAt` when the administrator looked at it. A seller may have changed it since. */
  @IsOptional()
  @IsISO8601()
  seenAt?: string;
}
