import { DiscountKind } from "@prisma/client";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsDate, IsEnum, IsInt, IsOptional, Matches, Max, Min } from "class-validator";
import { CODE_PATTERN, tidyCode } from "../discount";

const MOST_CENTS = 10_000_000;

/** Everything about a code. Saving one replaces all of it. */
export class SaveDiscountCodeDto {
  @Transform(({ value }) => (typeof value === "string" ? tidyCode(value) : value))
  @Matches(CODE_PATTERN, { message: "Use 4 to 20 letters and numbers for the code, such as SPRING10." })
  code!: string;

  @IsEnum(DiscountKind)
  kind!: DiscountKind;

  /** The percentage, or the amount in cents. It says nothing for free delivery. */
  @IsInt()
  @Min(0)
  @Max(MOST_CENTS)
  amount!: number;

  /** Left out or null when any order will do. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MOST_CENTS)
  minSpendCents?: number | null;

  /** Left out or null to start right away. */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: "Choose the first day from the calendar." })
  startsAt?: Date | null;

  /** Left out or null when it doesn't end. */
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: "Choose the last day from the calendar." })
  endsAt?: Date | null;

  /** Left out or null when it can be used any number of times. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxUses?: number | null;

  @IsBoolean()
  oncePerBuyer!: boolean;
}
