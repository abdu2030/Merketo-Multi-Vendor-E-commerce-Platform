import { IsOptional, Matches } from "class-validator";

export class PauseStallDto {
  /** The day the stall opens again, such as "2027-01-10". Left out when the seller doesn't know it yet. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "Choose the day you open again." })
  reopensOn?: string | null;
}
