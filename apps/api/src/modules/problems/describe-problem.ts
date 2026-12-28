import { ProblemKind } from "@prisma/client";

export type Mistake = { kind: ProblemKind; place: string; message: string };

const MOST_SIGNS = 400;

/** What a line in the log says went wrong, or undefined when another line says the same and why. */
export function readLog(line: unknown, context = "The API"): Mistake | undefined {
  const text = line instanceof Error ? (line.stack ?? line.message) : String(line);
  const fields = readFields(text);

  switch (fields?.event) {
    case undefined:
      return { kind: ProblemKind.BACKGROUND, place: context, message: shorten(text) };
    case "HTTP_REQUEST":
      return undefined;
    case "HTTP_EXCEPTION":
      return {
        kind: ProblemKind.REQUEST,
        place: `${fields.method} ${leaveOutWho(String(fields.route ?? fields.path))}`,
        message: shorten(`${fields.errorName}: ${fields.errorMessage}`, String(fields.stack ?? ""))
      };
    default:
      return { kind: ProblemKind.BACKGROUND, place: String(fields?.event), message: shorten(String(fields?.reason ?? "")) };
  }
}

/** The same for mistakes that only differ in a number, or in where our code has moved to since. */
export const nameOf = ({ kind, message, place }: Mistake) => [kind, place, message.replace(/ \(in .*\)$/, "").replace(/\d+/g, "0")].join("\n");

/** What happened and where in our code, in one line, without anything that tells who it happened to. */
export function shorten(text: string, stack = text) {
  const [, name = "", file = "", line = ""] = /\n\s+at (?:async )?(?:(\S+) \()?.*?\bdist[\\/](\S+?\.js):(\d+)/.exec(stack) ?? [];
  // Prisma shows our code and the values in between, and those can be about someone.
  const lines = text.split(/\n\s+at /)[0].split("\n").map((one) => one.trim()).filter(Boolean);
  const reason = lines.length > 2 ? `${lines[0]} … ${lines.at(-1)}` : lines.join(" ");
  const where = file ? ` (in ${name ? `${name}, ` : ""}${file.replaceAll("\\", "/")}:${line})` : "";

  return leaveOutWho(reason).slice(0, MOST_SIGNS - where.length) + where;
}

/** Email addresses, the end of web addresses, IP addresses, ids, phone numbers and other long numbers. None of them helps to repair something. */
export function leaveOutWho(text: string) {
  return text
    .replace(/[^\s"'`<>(]+@[^\s"'`<>),;]+/g, "[…]")
    .replace(/\?[^\s"'`)]+/g, "?[…]")
    .replace(/(?:[\da-f]{0,4}:){3,}[\da-f.]*/gi, "[…]")
    .replace(/[\w-]{16,}/g, (word) => (/\d/.test(word) ? "[…]" : word))
    .replace(/\+?\d[\d ().-]{5,}\d|\d{6,}/g, "[…]");
}

function readFields(text: string): Record<string, unknown> | undefined {
  if (!text.startsWith("{")) {
    return undefined;
  }

  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}
