import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { IsOptional, Length, Matches } from "class-validator";

/** For text that we print in emails, where many mail apps turn a web address into a link. */
export const WITHOUT_LINKS = /^(?!.*(?:\/\/|[\\@]|\.\p{L}{2}))/su;
export const NO_LINKS = "Leave out web and email addresses, and put a space after each full stop.";

/** Text that someone typed, without the spaces around it. The message is shown beside their field. */
export function IsText(min: number, max: number, message: string) {
  return applyDecorators(
    Transform(({ value }) => (typeof value === "string" ? value.trim() : value)),
    Length(min, max, { message })
  );
}

/** Someone's own name. We print it in emails, and anyone can sign up with someone else's address. */
export function IsFullName() {
  return applyDecorators(IsText(2, 80, "Enter your full name, in 2 to 80 characters."), Matches(WITHOUT_LINKS, { message: NO_LINKS }));
}

/** Text that may be left out. An empty field counts as left out. */
export function IsOptionalText(max: number, message: string) {
  return applyDecorators(
    Transform(({ value }) => (typeof value === "string" ? value.trim() || undefined : value)),
    IsOptional(),
    Length(1, max, { message })
  );
}

/** Text that we print in emails, where many mail apps turn a web address into a link. An empty field counts as left out. */
export function IsOptionalTextWithoutLinks(max: number, message: string) {
  return applyDecorators(IsOptionalText(max, message), Matches(/^(?!.*(?:[/\\:@]|\.\p{L}{2}))/su, { message }));
}

/** People write phone numbers in many ways, and copied ones can hold invisible marks. Only the count of digits has to make sense. */
export function IsOptionalPhone(message: string) {
  return applyDecorators(
    Transform(({ value }) => (typeof value === "string" ? value.normalize("NFKC").replace(/\p{Cf}/gu, "").trim() || undefined : value)),
    IsOptional(),
    Matches(/^(?=.{7,30}$)(?:[^\d\p{L}]*\d){7,15}[^\d\p{L}]*$/u, { message })
  );
}
