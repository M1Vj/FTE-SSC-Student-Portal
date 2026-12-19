import "server-only";
/** Stable JSON object key order across PostgreSQL JSONB round trips; arrays retain
 * their semantic order. Only plain JSON data is accepted. */
export function canonicalClearanceJson(value: unknown): string {
  const order = (v: unknown): unknown => {
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (Array.isArray(v)) return v.map(order);
    if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype)
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, order((v as Record<string, unknown>)[k])]),
      );
    throw new Error("Clearance configuration must contain only JSON data.");
  };
  return JSON.stringify(order(value));
}
