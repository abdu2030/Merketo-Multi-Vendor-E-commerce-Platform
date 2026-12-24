import { ArrayMaxSize, IsArray, IsISO8601, IsInt, Min } from "class-validator";

/** What the buyer's page shows. Only compared with what we worked out ourselves, never charged. */
export class ExpectedPaymentDto {
  @IsInt()
  @Min(0)
  totalCents!: number;

  /** The last day of each delivery that has one, such as "2026-12-28". */
  @IsArray()
  @ArrayMaxSize(100)
  @IsISO8601({}, { each: true })
  arrivals!: string[];
}
