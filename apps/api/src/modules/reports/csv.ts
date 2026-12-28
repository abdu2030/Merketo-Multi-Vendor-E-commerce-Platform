/**
 * A spreadsheet runs a cell that starts with one of these as a formula, and anyone can name a stall or search for something.
 * In many countries it also starts a new cell at a semicolon.
 */
const RUNS_AS_FORMULA = /(^|[;,\t\r\n])(?=\s*[=+\-@＝＋－＠])/g;
const NUMBER = /^-?\d+(\.\d+)?$/;

/** A file that spreadsheet programs open. The mark at the start tells Excel that other alphabets are in it. */
export function toCsv(head: string[], rows: (number | string)[][]) {
  return "\uFEFF" + [head, ...rows].map((row) => row.map(toCell).join(",") + "\r\n").join("");
}

export const toDollars = (cents: number) => (cents / 100).toFixed(2);

function toCell(value: number | string) {
  const text = String(value);
  const safe = NUMBER.test(text) ? text : text.replace(RUNS_AS_FORMULA, "$1'");

  return /[";,\r\n\t]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
