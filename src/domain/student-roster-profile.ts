import type { RosterImportPreviewRow, RosterReference } from "./student-roster-import";
/** Display details belong to one directory. The verified ledger ID and name stay intact. */
export type RosterProfile = { name: string; program: string; year: string; archived: boolean };
export function validProfile(value: unknown): value is RosterProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  const clean = (s: unknown, n: number) =>
    typeof s === "string" &&
    s.trim() === s &&
    s.length <= n &&
    !/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(s);
  return (
    Object.keys(p).length === 4 &&
    typeof p.archived === "boolean" &&
    clean(p.name, 160) &&
    !!p.name &&
    clean(p.program, 80) &&
    clean(p.year, 24)
  );
}
export function profileShape(value: unknown): value is RosterProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  return (
    Object.keys(p).length === 4 &&
    typeof p.name === "string" &&
    typeof p.program === "string" &&
    typeof p.year === "string" &&
    typeof p.archived === "boolean"
  );
}
/** Flag bad values on their source row. An edit can never be redirected to another member. */
export function checkRosterProfiles(
  reviewed: RosterImportPreviewRow[],
  references: readonly RosterReference[],
  details: { profiles: (RosterProfile | null)[]; editing: boolean[] } | undefined,
  corrected: Set<number>,
) {
  if (!details) return;
  const members = new Map(references.map((r) => [r.studentId, r.name]));
  for (const row of reviewed) {
    const i = row.row - 1,
      p = details.profiles[i],
      editing = details.editing[i];
    const id = row.normalizedId ?? "";
    if (!p && !editing) continue;
    if (
      !p ||
      !validProfile(p) ||
      (editing
        ? corrected.has(row.row) ||
          !members.has(id) ||
          members.get(id)?.trim() !== row.input.name?.trim()
        : members.has(id) || p.name !== row.input.name?.trim() || p.archived)
    ) {
      row.status = "needs_review";
      row.problems.push(!editing && members.has(id) ? "duplicate_import_id" : "invalid_profile");
    }
  }
}
