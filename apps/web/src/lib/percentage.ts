/** Nobody asks for more, so more is a typing mistake. The API refuses it as well. */
const HIGHEST_BASIS_POINTS = 5000;

/** "15", "7.25", "7,25" and "15%" all work. The answer is in hundredths of a percent, or undefined when we can't use it. */
export function readPercentage(typed: string) {
  const [, number] = /^(\d{1,3}(?:[.,]\d{1,2})?)\s*%?$/.exec(typed.trim()) ?? [];
  const basisPoints = number ? Math.round(Number(number.replace(",", ".")) * 100) : undefined;

  return basisPoints !== undefined && basisPoints <= HIGHEST_BASIS_POINTS ? basisPoints : undefined;
}
