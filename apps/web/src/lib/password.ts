export const passwordHint = "Use 12–128 characters with an uppercase letter, a lowercase letter, and a number.";

export function passwordError(password: string) {
  const length = Array.from(password).length;
  if (length < 12) return "Use at least 12 characters for your password.";
  if (length > 128) return "Shorten your password to 128 characters or fewer.";
  if (/[\r\n\u2028\u2029]/.test(password)) return "Remove the line breaks from your password.";

  const missing = [];
  if (!/[A-Z]/.test(password)) missing.push("an uppercase letter (A–Z)");
  if (!/[a-z]/.test(password)) missing.push("a lowercase letter (a–z)");
  if (!/[0-9]/.test(password)) missing.push("a number (0–9)");
  return missing.length ? `Add ${missing.join(" and ")} to your password.` : undefined;
}
