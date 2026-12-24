import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { IsOptional, Length } from "class-validator";

/** Text that someone typed, without the spaces around it. The message is shown beside their field. */
export function IsText(min: number, max: number, message: string) {
  return applyDecorators(
    Transform(({ value }) => (typeof value === "string" ? value.trim() : value)),
    Length(min, max, { message })
  );
}

/** Text that may be left out. An empty field counts as left out. */
export function IsOptionalText(max: number, message: string) {
  return applyDecorators(TrimOrLeaveOut(), IsOptional(), Length(1, max, { message }));
}

export function TrimOrLeaveOut() {
  return Transform(({ value }) => (typeof value === "string" ? value.trim() || undefined : value));
}
