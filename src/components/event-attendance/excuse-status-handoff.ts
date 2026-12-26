const handoffLifetime = 5 * 60 * 1000;
export const referencePattern = /^FTEEX1:[A-Za-z0-9_-]{43}$/;
const key = (code: string) => `fte-excuse-status:${code}`;

export function handOffExcuseReference(code: string, reference: string) {
  try {
    if (referencePattern.test(reference))
      sessionStorage.setItem(
        key(code),
        JSON.stringify({ reference, expiresAt: Date.now() + handoffLifetime }),
      );
  } catch {
    // The status form still accepts a manually entered code.
  }
}

export function takeExcuseReference(code: string) {
  try {
    const value = sessionStorage.getItem(key(code));
    if (!value) return "";
    sessionStorage.removeItem(key(code));
    const { reference, expiresAt } = JSON.parse(value);
    if (
      typeof reference === "string" &&
      referencePattern.test(reference) &&
      typeof expiresAt === "number" &&
      expiresAt > Date.now()
    )
      return reference;
  } catch {
    // Blocked or malformed storage leaves the status form empty.
  }
  return "";
}
