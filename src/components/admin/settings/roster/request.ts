import { profile as termProfile, mapChanges, type Row } from "./draft";
import type { RosterProfile } from "@/domain/student-roster-profile";
export type PreviewReviewedRow = {
  row: number;
  input: { studentId?: string; name?: string };
  normalizedId: string | null;
  status: "needs_review" | "existing_id_candidate" | "new_id_candidate";
  problems: string[];
};

export type Preview = {
  sourceDigest: string;
  unresolvedCount: number;
  candidateCount: number;
  reviewed?: PreviewReviewedRow[];
  excludedRows?: number[];
};

export type RosterIdentity = { studentId: string; name: string };
export type RosterMembership = { termId: string; studentId: string };

export type RosterBootstrapResult = {
  termId: string;
  templateId: string;
  termLabel: string;
  roster: {
    revision: number;
    identities: RosterIdentity[];
    profiles?: Record<string, RosterProfile>;
    memberships: RosterMembership[];
  };
  pendingHandles?: string[];
};

export type RosterBootstrap = RosterBootstrapResult & { sessionKey: string };

export type RosterView = {
  handle: string;
  status: string;
  digest?: string;
  rows?: { sourceRow: number; profile?: RosterProfile; studentId: string; name: string }[];
  confirmationAllowed?: boolean;
  newIdentities?: number;
  newMemberships?: number;
  receipt?: {
    status?: string;
    requestId?: string;
    planId?: string;
    digest?: string;
    revision?: number;
    insertedIdentities?: number;
    insertedMemberships?: number;
    historicalReceipt?: boolean;
  };
};

export const DEFAULT_EVIDENCE_FALLBACK = "Manual roster entry";
export const cleanNote = (value: string) =>
  value
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

function effectiveEvidenceForRow(row: Row, sourceNote: string) {
  return cleanNote(row.evidence) || cleanNote(sourceNote) || DEFAULT_EVIDENCE_FALLBACK;
}

export function reviewRequest(
  boot: RosterBootstrap,
  rows: Row[],
  sourceNote: string,
  preview: Preview | null,
) {
  return {
    termId: boot.termId,
    ...mapChanges(rows, boot.roster.revision),
    resolutions: preview
      ? rows.flatMap<
          | { row: number; action: "exclude"; reason: string; evidenceReference: string }
          | {
              row: number;
              action: "correct_id" | "same_student";
              studentId?: string;
              reason: string;
              evidenceReference: string;
            }
        >((row, index) =>
          row.exclude
            ? [
                {
                  row: index + 1,
                  action: "exclude",
                  reason: row.reason.trim(),
                  evidenceReference: effectiveEvidenceForRow(row, sourceNote),
                },
              ]
            : row.correction.trim() || row.sameStudent
              ? [
                  {
                    row: index + 1,
                    action: row.sameStudent ? "same_student" : "correct_id",
                    studentId: row.correction.trim() || undefined,
                    reason: row.reason.trim(),
                    evidenceReference: effectiveEvidenceForRow(row, sourceNote),
                  },
                ]
              : [],
        )
      : [],
    ...(preview ? { expectedSourceDigest: preview.sourceDigest } : {}),
  };
}
export function attest(rows: Row[], sourceNote: string) {
  return rows.flatMap((row, index) =>
    row.exclude
      ? []
      : [
          {
            row: index + 1,
            studentId: (row.correction.trim() || row.studentId.trim()).toUpperCase(),
            evidenceReference: effectiveEvidenceForRow(row, sourceNote),
          },
        ],
  );
}
/** The confirmation covers exactly the rows and term details shown in Review. */
export function matchesReview(view: RosterView, rows: Row[]) {
  if (view.status !== "review" || !view.confirmationAllowed || !view.digest || !view.rows?.length)
    return false;
  const expected = mapChanges(rows, 0);
  const retained = rows.flatMap((row, index) => (row.exclude ? [] : [index]));
  return (
    view.rows.length === retained.length &&
    view.rows.every((row, index) => {
      const source = retained[index];
      const profile =
        expected.details?.profiles[source] ??
        (rows[source].sameStudent ? termProfile(rows[source]) : null);
      if (
        row.sourceRow !== source + 1 ||
        row.studentId !==
          (rows[source].correction.trim() || rows[source].studentId.trim()).toUpperCase() ||
        row.name !== expected.rows[source].name.trim()
      )
        return false;
      return profile
        ? row.profile?.name === profile.name &&
            row.profile.program === profile.program &&
            row.profile.year === profile.year &&
            row.profile.archived === profile.archived
        : !row.profile;
    })
  );
}
