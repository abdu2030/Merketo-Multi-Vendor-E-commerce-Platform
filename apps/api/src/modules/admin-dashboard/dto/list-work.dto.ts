import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, Max, Min } from "class-validator";

export const WORK_GROUPS = ["stalls", "products", "returns", "reports", "money"] as const;
export type WorkGroup = (typeof WORK_GROUPS)[number];

/** Each page looks at everything before it, so there is an end. Whoever comes this far has decided about nothing yet. */
export const LAST_WORK_PAGE = 50;

export class ListWorkDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LAST_WORK_PAGE)
  page?: number;

  @IsOptional()
  @IsIn(WORK_GROUPS)
  show?: WorkGroup;
}
