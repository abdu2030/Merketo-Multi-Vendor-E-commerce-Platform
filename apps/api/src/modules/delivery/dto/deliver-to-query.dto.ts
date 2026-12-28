import { IsOptional } from "class-validator";
import { IsCountry } from "./is-country.decorator";

export class DeliverToQueryDto {
  /** The country to work out delivery for. */
  @IsOptional()
  @IsCountry("code")
  deliverTo?: string;
}
