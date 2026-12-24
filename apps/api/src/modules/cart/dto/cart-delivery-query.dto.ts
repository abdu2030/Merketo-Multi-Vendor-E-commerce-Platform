import { IsString, MaxLength } from "class-validator";

export class CartDeliveryQueryDto {
  /** A country's code, or its name as it is written in a saved address. Nobody with prices delivers to one we don't know. */
  @IsString()
  @MaxLength(80)
  deliverTo!: string;
}
