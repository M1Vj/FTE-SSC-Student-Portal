export type ClearanceSourceCatalog = {
  payments: { id: string; label: string; version: number; chargeCents: number }[];
  attendance: { id: string; label: string; revision: number }[];
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, fields: string[]) =>
  Object.keys(v).sort().join() === fields.sort().join();
/** Bounded display projection only. This catalog never authorizes a policy or decision. */
export function readClearanceSourceCatalog(value: unknown): ClearanceSourceCatalog {
  if (!object(value) || !exact(value, ["payments", "attendance"]))
    throw Error("Source catalog unavailable.");
  for (const kind of ["payments", "attendance"] as const) {
    const rows = value[kind];
    if (!Array.isArray(rows) || rows.length > 100) throw Error("Source catalog unavailable.");
    const seen = new Set<string>();
    for (const row of rows) {
      const version = kind === "payments" ? "version" : "revision";
      if (
        !object(row) ||
        !exact(
          row,
          kind === "payments"
            ? ["id", "label", "version", "chargeCents"]
            : ["id", "label", "revision"],
        ) ||
        typeof row.id !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(row.id) ||
        seen.has(row.id) ||
        typeof row.label !== "string" ||
        row.label.length < 1 ||
        row.label.length > 300 ||
        row.label.trim() !== row.label ||
        /[\p{Cc}\p{Cf}]/u.test(row.label) ||
        !Number.isSafeInteger(row[version]) ||
        (row[version] as number) < 1 ||
        (kind === "payments" &&
          (!Number.isSafeInteger(row.chargeCents) ||
            (row.chargeCents as number) < 1 ||
            (row.chargeCents as number) > 100000000))
      )
        throw Error("Source catalog unavailable.");
      seen.add(row.id);
    }
  }
  return structuredClone(value) as ClearanceSourceCatalog;
}
import type { ClearanceConfigurationDraft } from "./clearance-configuration";
export function configurationSourceErrors(
  draft: ClearanceConfigurationDraft,
  catalog: ClearanceSourceCatalog,
): string[] {
  return draft.requirements.flatMap((r, index) => {
    if (r.kind === "manual") return [];
    const source = (r.kind === "payment" ? catalog.payments : catalog.attendance).find(
      (value) => value.id === r.sourceId,
    );
    if (!source) return [`Requirement ${index + 1}: select an available source for this term.`];
    if (
      r.kind === "payment" &&
      "chargeCents" in source &&
      r.chargeCents !== String(source.chargeCents)
    )
      return [`Requirement ${index + 1}: review and select the changed catalog charge.`];
    return [];
  });
}
