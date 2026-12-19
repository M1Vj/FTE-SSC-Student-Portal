import "server-only";
import { createHash } from "node:crypto";
import {
  previewRosterImport,
  type RosterImportRow,
  type RosterReference,
} from "../../domain/student-roster-import";
import { ClearanceAccessError, requireClearanceAccess } from "./access";

export type RosterResolution = {
  row: number;
  action: "correct_id" | "exclude";
  studentId?: string;
  reason: string;
  evidenceReference: string;
};
export type RosterPreviewInput = {
  termId: string;
  rows: readonly RosterImportRow[];
  resolutions: readonly RosterResolution[];
  /** Required for changes; obtained from a prior unmodified preview of this source. */
  expectedSourceDigest?: string;
};
export type RosterPreviewDependencies = {
  authenticatedSubject(): Promise<string | null>;
  readGrants(subject: string, termId: string): Promise<unknown>;
  /** Must return a complete authorized term directory, not an arbitrary client snapshot. */
  readDirectory(
    subject: string,
    termId: string,
    studentIds?: readonly string[],
  ): Promise<{ termId: string; revision: string; references: readonly RosterReference[] }>;
};
const issuedPreviews = new WeakMap<object, unknown>();
export function snapshotIssuedRosterPreview(
  preview: Awaited<ReturnType<typeof previewScopedRoster>>,
) {
  const stored = issuedPreviews.get(preview);
  if (!stored || JSON.stringify(stored) !== JSON.stringify(preview))
    throw new ClearanceAccessError(403);
  return structuredClone(stored) as Awaited<ReturnType<typeof previewScopedRoster>>;
}

export class RosterPreviewError extends Error {
  constructor(
    message: string,
    public status: 400 | 409,
  ) {
    super(message);
  }
}
const bounded = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= max &&
  !/[\p{Cc}\p{Cf}]/u.test(value);

/** Inactive server adapter. No database writes, verified identity claims, or attendance conclusions.
 * An eventual route must add same-origin, body-size and rate guards before calling this service.
 * No persistence, signing authority or import capability is supplied by this module. */
export async function previewScopedRoster(
  input: RosterPreviewInput,
  dependencies: RosterPreviewDependencies,
) {
  if (
    !input ||
    !bounded(input.termId, 200) ||
    !Array.isArray(input.rows) ||
    !Array.isArray(input.resolutions) ||
    input.resolutions.length > 5000 ||
    input.rows.length > 5000
  )
    throw new RosterPreviewError("Invalid roster preview request.", 400);
  // Snapshot caller values before the first await, and reject unsupported row fields/types.
  const termId = input.termId;
  const expected = input.expectedSourceDigest;
  const rows = Array.from(input.rows, (row) => {
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      Object.keys(row).some((key) => key !== "studentId" && key !== "name") ||
      (row.studentId !== undefined && typeof row.studentId !== "string") ||
      (row.name !== undefined && typeof row.name !== "string") ||
      (row.studentId?.length ?? 0) > 200 ||
      (row.name?.length ?? 0) > 200
    )
      throw new RosterPreviewError("Invalid source row.", 400);
    return { studentId: row.studentId, name: row.name };
  });
  if (rows.length > 5000) throw new RosterPreviewError("Too many source rows.", 400);
  const decisions = Array.from(input.resolutions, (d) => {
    if (
      !d ||
      !Number.isSafeInteger(d.row) ||
      d.row < 1 ||
      d.row > rows.length ||
      !["correct_id", "exclude"].includes(d.action) ||
      !bounded(d.reason, 500) ||
      !bounded(d.evidenceReference, 200) ||
      (d.action === "correct_id" ? !bounded(d.studentId, 64) : d.studentId !== undefined)
    )
      throw new RosterPreviewError(
        "Each decision needs a source row, reason and identity evidence reference.",
        400,
      );
    return {
      row: d.row,
      action: d.action,
      studentId: d.studentId,
      reason: d.reason.trim(),
      evidenceReference: d.evidenceReference.trim(),
    };
  });
  if (new Set(decisions.map((d) => d.row)).size !== decisions.length)
    throw new RosterPreviewError("Only one decision per source row is allowed.", 400);
  const access = await requireClearanceAccess(termId, dependencies);
  if (!access.canConfigure) throw new ClearanceAccessError(403);
  let directory;
  try {
    directory = await dependencies.readDirectory(
      access.actor,
      termId,
      Array.from(
        new Set(
          rows
            .map((r) => r.studentId)
            .filter(
              (id): id is string =>
                typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/.test(id.trim()),
            )
            .map((id) => id.trim().toUpperCase()),
        ),
      ),
    );
  } catch {
    throw new ClearanceAccessError(503);
  }
  if (
    !directory ||
    directory.termId !== termId ||
    !bounded(directory.revision, 200) ||
    !Array.isArray(directory.references)
  )
    throw new ClearanceAccessError(503);
  let baseline;
  try {
    baseline = previewRosterImport(rows, directory.references);
  } catch {
    throw new ClearanceAccessError(503);
  }
  // Directory revision, actual contents, source and actor are all bound to the review.
  const sourceDigest = createHash("sha256")
    .update(
      JSON.stringify({
        termId,
        actor: access.actor,
        revision: directory.revision,
        references: directory.references,
        rows,
      }),
    )
    .digest("hex");
  if ((decisions.length > 0 || expected !== undefined) && expected !== sourceDigest)
    throw new RosterPreviewError(
      "Roster source or directory changed. Start a new preview and review every decision.",
      409,
    );
  const byRow = new Map(decisions.map((d) => [d.row, d]));
  const retained = rows.flatMap((row, index) => {
    const decision = byRow.get(index + 1);
    if (decision?.action === "exclude") return [];
    return [
      {
        sourceRow: index + 1,
        row: decision?.action === "correct_id" ? { ...row, studentId: decision.studentId } : row,
      },
    ];
  });
  // Keep the original-source digest stable when an explicit correction adds a
  // previously unrequested ID, while checking authorized directory entries.
  let correctedDirectory = directory;
  if (decisions.some((d) => d.action === "correct_id")) {
    correctedDirectory = await dependencies.readDirectory(
      access.actor,
      termId,
      Array.from(
        new Set(
          retained
            .map((r) => r.row.studentId)
            .filter(
              (id): id is string =>
                typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/.test(id.trim()),
            )
            .map((id) => id.trim().toUpperCase()),
        ),
      ),
    );
    if (
      !correctedDirectory ||
      correctedDirectory.termId !== termId ||
      correctedDirectory.revision !== directory.revision ||
      !Array.isArray(correctedDirectory.references)
    )
      throw new RosterPreviewError("Roster directory changed. Start a new preview.", 409);
  }
  const reviewed = previewRosterImport(
    retained.map((r) => r.row),
    correctedDirectory.references,
  ).map((row, index) => ({ ...row, row: retained[index].sourceRow }));
  const fresh = await requireClearanceAccess(termId, dependencies);
  if (fresh.actor !== access.actor || !fresh.canConfigure) throw new ClearanceAccessError(403);
  const result = {
    mode: "preview_only" as const,
    termId,
    sourceDigest,
    directoryRevision: directory.revision,
    baseline,
    reviewed,
    decisions: decisions.map((d) => ({ ...d, actor: access.actor })),
    excludedRows: decisions.filter((d) => d.action === "exclude").map((d) => d.row),
    unresolvedCount: reviewed.filter((row) => row.status === "needs_review").length,
    /** Never an import authorization, identity verification, or clearance eligibility claim. */
    candidateCount: reviewed.filter((row) => row.status !== "needs_review").length,
  };
  issuedPreviews.set(result, structuredClone(result));
  return result;
}
