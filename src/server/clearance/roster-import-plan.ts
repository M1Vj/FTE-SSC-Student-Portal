import "server-only";
/** Inactive server-issued import planning. No database writes or route adapter. */
import { createHash } from "node:crypto";
import {
  previewRosterImport,
  type RosterImportRow,
  type RosterReference,
} from "../../domain/student-roster-import";
export type Snapshot = {
  revision: number;
  identities: RosterReference[];
  memberships: { termId: string; studentId: string }[];
};
export type Attestation = {
  row: number;
  studentId: string;
  evidenceReference: string;
};
export type ImportPlan = {
  actor: string;
  termId: string;
  expectedRevision: number;
  sourceDigest: string;
  resolveUnscopedIdentities?: true;
  retainedRows: RosterImportRow[];
  identities: RosterReference[];
  memberships: { termId: string; studentId: string }[];
  attestations: Attestation[];
  preconditions: {
    studentId: string;
    identity: RosterReference | null;
    member: boolean;
  }[];
  digest: string;
};
const issuedPlans = new WeakMap<ImportPlan, ImportPlan>();
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const text = (value: unknown, limit = 200): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= limit &&
  value === value.trim() &&
  !/[\p{Cc}\p{Cf}]/u.test(value);
const canonical = (id: string) => id.trim().toUpperCase();

/** Inputs represent trusted server snapshots and a reviewed retained-row projection.
 * sourceDigest must bind original rows plus correction/exclusion evidence in the plan store.
 * This model requires explicit ID attestations even for existing memberships. */
export function preparePlan(
  actor: string,
  termId: string,
  sourceDigest: string,
  rows: RosterImportRow[],
  attestations: Attestation[],
  snapshot: Snapshot,
  resolveUnscopedIdentities?: true,
): ImportPlan {
  if (
    !text(actor) ||
    !text(termId) ||
    !/^[a-f0-9]{64}$/.test(sourceDigest) ||
    !Number.isSafeInteger(snapshot?.revision) ||
    snapshot.revision < 0 ||
    !Array.isArray(snapshot.identities) ||
    !Array.isArray(snapshot.memberships) ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 5000 ||
    !Array.isArray(attestations) ||
    attestations.length !== rows.length
  )
    throw new Error("Invalid trusted input");
  const preview = previewRosterImport(rows, snapshot.identities);
  if (preview.some((row) => row.status === "needs_review"))
    throw new Error("Unresolved roster rows");
  const global = new Map(
    snapshot.identities.map((identity) => [canonical(identity.studentId), identity]),
  );
  if (global.size !== snapshot.identities.length) throw new Error("Ambiguous global identities");
  const memberships = new Set<string>();
  for (const membership of snapshot.memberships) {
    if (
      !membership ||
      !text(membership.termId) ||
      !text(membership.studentId) ||
      membership.studentId !== canonical(membership.studentId) ||
      !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(membership.studentId)
    )
      throw new Error("Invalid membership snapshot");
    const key = JSON.stringify([membership.termId, membership.studentId]);
    if (memberships.has(key)) throw new Error("Duplicate membership snapshot");
    memberships.add(key);
  }
  const proofs = Array.from(attestations, (proof) => {
    if (
      !proof ||
      !Number.isSafeInteger(proof.row) ||
      proof.row < 1 ||
      proof.row > rows.length ||
      !text(proof.studentId, 64) ||
      !text(proof.evidenceReference, 200) ||
      proof.studentId !== preview[proof.row - 1].normalizedId
    )
      throw new Error("Explicit exact-ID evidence is required");
    return {
      row: proof.row,
      studentId: proof.studentId,
      evidenceReference: proof.evidenceReference,
    };
  }).sort((a, b) => a.row - b.row);
  if (new Set(proofs.map((proof) => proof.row)).size !== rows.length)
    throw new Error("Every retained row requires evidence");
  const plan = {
    actor,
    termId,
    expectedRevision: snapshot.revision,
    sourceDigest,
    ...(resolveUnscopedIdentities ? { resolveUnscopedIdentities } : {}),
    retainedRows: rows.map((row) => ({ studentId: row.studentId, name: row.name })),
    identities: preview
      .filter((row) => !global.has(row.normalizedId!))
      .map((row) => ({
        studentId: row.normalizedId!,
        name: row.input.name!.trim(),
      })),
    memberships: preview
      .filter((row) => !memberships.has(JSON.stringify([termId, row.normalizedId])))
      .map((row) => ({ termId, studentId: row.normalizedId! })),
    attestations: proofs,
    preconditions: preview.map((row) => ({
      studentId: row.normalizedId!,
      identity: global.get(row.normalizedId!)
        ? structuredClone(global.get(row.normalizedId!)!)
        : null,
      member: memberships.has(JSON.stringify([termId, row.normalizedId])),
    })),
  };
  const issued = { ...plan, digest: digest(plan) };
  issuedPlans.set(issued, structuredClone(issued));
  return issued;
}

/** Only issued, unchanged plans may enter durable draft storage. */
export function snapshotIssuedRosterPlan(plan: ImportPlan): ImportPlan {
  const stored = issuedPlans.get(plan);
  const { digest: supplied, ...content } = plan;
  if (!stored || supplied !== stored.digest || digest(content) !== stored.digest)
    throw new Error("Unissued or changed roster plan");
  return structuredClone(stored);
}
