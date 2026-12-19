/** Shared email validation; safe for browser-side form validation. */
export function normalizeAdminEmail(value: string): string {
  return value.trim().normalize("NFC").toLowerCase();
}

export function isValidAdminEmail(value: string): boolean {
  const email = normalizeAdminEmail(value);
  if (email.length > 254 || email.length < 3 || /[\p{Cc}\s]/u.test(email)) return false;
  const parts = email.split("@");
  if (parts.length !== 2 || !/^[^@.]+(?:\.[^@.]+)*$/u.test(parts[0])) return false;
  const labels = parts[1].split(".");
  return (
    labels.length >= 2 &&
    labels.every(
      (label) =>
        label.length > 0 &&
        label.length <= 63 &&
        /^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?$/u.test(label),
    )
  );
}
