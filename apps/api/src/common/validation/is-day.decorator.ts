import { isISO8601, ValidateBy } from "class-validator";

const DAY = /^2\d{3}-\d{2}-\d{2}$/;

/** A day that is on the calendar, such as "2028-02-29". */
export function IsDay(message: string) {
  return ValidateBy({ name: "isDay", validator: { validate: (value) => typeof value === "string" && DAY.test(value) && isISO8601(value, { strict: true }) } }, { message });
}
