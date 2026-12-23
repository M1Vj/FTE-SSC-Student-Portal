/** Read-only preview. A candidate is NOT a verified identity or an attendance decision. */
export type RosterImportRow = { studentId?: string; name?: string };
export type RosterReference = { studentId: string; name: string };
export type RosterImportProblem =
  | "missing_id"
  | "invalid_id"
  | "missing_name"
  | "invalid_name"
  | "duplicate_import_id"
  | "ambiguous_reference_id"
  | "invalid_profile"
  | "verified_name_conflict"
  | "same_student_unneeded"
  | "name_conflict"
  | "payment_id_incompatible";
export type RosterImportPreviewRow = {
  /** One-based position in the supplied rows, not a physical CSV line. */
  row: number;
  input: RosterImportRow;
  normalizedId: string | null;
  status: "needs_review" | "existing_id_candidate" | "new_id_candidate";
  problems: RosterImportProblem[];
};
export const MAX_ROSTER_PREVIEW_ROWS = 5000;
const idKey = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const id = value.trim();
  // Validate before case folding: Unicode letters such as ß must not turn into
  // another student's ASCII identifier (SS).
  return id.length <= 64 && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(id) ? id.toUpperCase() : null;
};
const nameKey = (name: unknown): string | null => {
  if (
    typeof name !== "string" ||
    name.length > 160 ||
    /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(name)
  )
    return null;
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() || null;
};

/**
 * The caller supplies an authorized, scoped directory snapshot. This function never
 * writes, resolves names to identities, combines records, or interprets signatures.
 * ID normalization is explicit in the preview; source input is retained unchanged.
 * All occurrences of a repeated ID require review, including the first occurrence.
 */
export function previewRosterImport(
  rows: readonly RosterImportRow[],
  references: readonly RosterReference[] = [],
): RosterImportPreviewRow[] {
  if (
    !Array.isArray(rows) ||
    !Array.isArray(references) ||
    rows.length > MAX_ROSTER_PREVIEW_ROWS ||
    references.length > MAX_ROSTER_PREVIEW_ROWS
  )
    throw new Error("Roster preview supports at most 5000 rows per input.");
  const importedCounts = new Map<string, number>();
  const existing = new Map<string, RosterReference[]>();
  for (const reference of references) {
    const key = idKey(reference?.studentId);
    if (!key || !nameKey(reference?.name)) throw new Error("Invalid directory reference.");
    existing.set(key, [...(existing.get(key) ?? []), reference]);
  }
  for (const row of rows) {
    const key = idKey(row?.studentId);
    if (key) importedCounts.set(key, (importedCounts.get(key) ?? 0) + 1);
  }
  return Array.from(rows, (input, index) => {
    const key = idKey(input?.studentId);
    const name = nameKey(input?.name);
    const problems: RosterImportProblem[] = [];
    if (!key)
      problems.push(
        input?.studentId == null ||
          input.studentId === "" ||
          (typeof input.studentId === "string" && !input.studentId.trim())
          ? "missing_id"
          : "invalid_id",
      );
    if (!name)
      problems.push(
        input?.name == null ||
          input.name === "" ||
          (typeof input.name === "string" && !input.name.trim())
          ? "missing_name"
          : "invalid_name",
      );
    const matches = key ? (existing.get(key) ?? []) : [];
    if (key && (importedCounts.get(key) ?? 0) > 1) problems.push("duplicate_import_id");
    if (matches.length > 1) problems.push("ambiguous_reference_id");
    if (matches.length === 1 && name && nameKey(matches[0].name) !== name)
      problems.push("name_conflict");
    // Payment currently accepts a narrower ID grammar than attendance. Do not rewrite IDs.
    if (key && (key.length > 40 || !/^[A-Z0-9-]+$/.test(key)))
      problems.push("payment_id_incompatible");
    return {
      row: index + 1,
      input: { studentId: input?.studentId, name: input?.name },
      normalizedId: key,
      status: problems.length
        ? "needs_review"
        : matches.length
          ? "existing_id_candidate"
          : "new_id_candidate",
      problems,
    };
  });
}
