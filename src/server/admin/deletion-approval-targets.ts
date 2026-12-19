import "server-only";

import type { DeletionApprovalTarget } from "@/domain/deletion-approvals";
import { DOCUMENT_ID } from "@/domain/document-uploads";
import { DocumentError } from "./document-storage";
import { documentRest, documentScope, findDocument } from "./document-uploads";
import { getAdminStore } from "./get-store";
import {
  HARD_DELETE_TARGETS,
  isHardDeleteKind,
  isStageTwoHardDeleteKind,
  type HardDeleteKind,
  type HardDeleteSnapshot,
  type StageTwoHardDeleteKind,
} from "./hard-delete";
import { listLegacyDocumentCatalog } from "./legacy-documents";
import { fail, ok, type AdminMode, type AdminResult } from "./result";
import { readSandboxHardDeleteTarget } from "./sandbox-store";
import { isProjectVisibilityVersion, parseId } from "./validation";

type HardTarget = Extract<DeletionApprovalTarget, { kind: HardDeleteKind }>;
export type ApprovalTarget =
  | (Omit<HardTarget, "kind"> & { kind: Exclude<HardDeleteKind, "term"> })
  | Exclude<DeletionApprovalTarget, HardTarget>;

export const UNSAFE_TEXT = /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u;

const NAMESPACES = {
  event: "admin-events",
  project: "admin-projects",
  expense: "admin-expenses",
  record: "admin-records",
  meeting: "admin-meetings",
  officer: "admin-officers",
  message: "admin-messages",
  payable: "admin-payments-roster",
  payment_submission: "admin-payments-roster",
  attendance_event: "admin-event-attendance",
  attendance_excuse: "admin-event-attendance",
} as const satisfies Record<Exclude<HardDeleteKind, "term">, string>;

export function approvalRequestNamespace(target: ApprovalTarget) {
  if (target.kind === "legacy-document")
    return target.section === "finances" ? "admin-expenses" : "admin-records";
  if (target.kind === "uploaded-document") return `admin-documents-${target.parent.section}`;
  return NAMESPACES[target.kind];
}

function isObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function onlyFields(value: Record<string, unknown>, fields: readonly string[]) {
  return Reflect.ownKeys(value).every((key) => typeof key === "string" && fields.includes(key));
}

function isExactId(value: unknown): value is string {
  const id = parseId(value, 128);
  return id.ok && id.value === value;
}

function validVersion(kind: HardDeleteKind, value: unknown): value is string | number {
  if (!isStageTwoHardDeleteKind(kind)) return isProjectVisibilityVersion(value);
  return (
    typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2_147_483_647
  );
}

export function parseApprovalTarget(raw: unknown): ApprovalTarget | null {
  if (!isObject(raw)) return null;
  const { kind, id, label } = raw;
  if (
    !isExactId(id) ||
    typeof label !== "string" ||
    !label.trim() ||
    label.length > 2048 ||
    UNSAFE_TEXT.test(label)
  )
    return null;
  const common = { id, label };
  const commonFields = ["kind", "id", "label"];
  if (kind === "legacy-document") {
    const { section, termId } = raw;
    if (
      !onlyFields(raw, [...commonFields, "section", "termId"]) ||
      (section !== "finances" && section !== "records") ||
      !isExactId(termId)
    )
      return null;
    return { kind, ...common, section, termId };
  }
  if (kind === "uploaded-document") {
    const parent = raw.parent;
    if (!onlyFields(raw, [...commonFields, "parent"]) || !DOCUMENT_ID.test(id) || !isObject(parent))
      return null;
    const { section, id: parentId } = parent;
    if (
      !onlyFields(parent, ["section", "id"]) ||
      (section !== "projects" && section !== "finances" && section !== "meetings") ||
      !isExactId(parentId)
    )
      return null;
    return { kind, ...common, parent: { section, id: parentId } };
  }
  if (
    !isHardDeleteKind(kind) ||
    kind === "term" ||
    !onlyFields(raw, [...commonFields, "version"]) ||
    (isStageTwoHardDeleteKind(kind) && !DOCUMENT_ID.test(id))
  )
    return null;
  const version = raw.version;
  if (version !== undefined && !validVersion(kind, version)) return null;
  return { kind, ...common, version };
}

const STAGE_TWO_READS = {
  payable: { table: "council_payables", select: "label:config->>title,version" },
  payment_submission: { table: "council_payment_submissions", select: "label:reference,version" },
  attendance_event: {
    table: "event_attendance_events",
    select: "label:data->>title,version:revision",
  },
  attendance_excuse: {
    table: "event_attendance_excuses",
    select: "label:data->student->>name,student_id,version:data->revision",
  },
} as const satisfies Record<StageTwoHardDeleteKind, { table: string; select: string }>;

async function readLiveHardDeleteTarget(
  kind: Exclude<HardDeleteKind, "term">,
  id: string,
): Promise<HardDeleteSnapshot | null> {
  const filter = new URLSearchParams({ limit: "2" });
  let table: string;
  let termId: string | undefined;
  if (isStageTwoHardDeleteKind(kind)) {
    const source = STAGE_TWO_READS[kind];
    table = source.table;
    filter.set("id", `eq.${id}`);
    filter.set("select", source.select);
  } else {
    const source = HARD_DELETE_TARGETS[kind];
    table = source.table;
    filter.set(source.key, `eq.${id}`);
    filter.set("council_id", "eq.fte-ssc");
    filter.set("select", `label:${source.label},version:updated_at`);
    if (source.currentTerm) {
      termId = (await getAdminStore().getCurrentTerm()).id;
      filter.set("term_id", `eq.${termId}`);
    }
  }
  const rows = await documentRest(`${table}?${filter}`, "GET");
  if (!rows.length) return null;
  if (rows.length !== 1) throw new Error("Deletion target is ambiguous.");
  const { label, student_id: studentId, version } = rows[0]!;
  const name = label ?? studentId;
  return {
    label: typeof name === "string" && name ? name : "DELETE",
    version: typeof version === "string" || typeof version === "number" ? version : null,
    termId,
  };
}

export async function captureApprovalTarget(
  target: ApprovalTarget,
  mode: AdminMode,
): Promise<AdminResult<{ target: ApprovalTarget; termId?: string }>> {
  const changed = () =>
    fail("conflict", "This item changed. Reload it before requesting deletion.");
  if (target.kind === "legacy-document") {
    if ((await getAdminStore().getCurrentTerm()).id !== target.termId) return changed();
    const { entries } = await listLegacyDocumentCatalog(target.section, target.termId);
    if (entries.find(({ id }) => id === target.id)?.title !== target.label) return changed();
    return ok(mode, { target, termId: target.termId });
  }
  if (target.kind === "uploaded-document") {
    const scope = await documentScope(target.parent);
    const document = await findDocument(scope, target.id);
    if (document.name !== target.label || document.removing) return changed();
    return ok(mode, { target, termId: scope.termId });
  }
  const snapshot =
    mode === "sandbox"
      ? readSandboxHardDeleteTarget(target.kind, target.id)
      : await readLiveHardDeleteTarget(target.kind, target.id);
  if (!snapshot) return fail("not_found", "This item was not found.");
  const { label, version, termId } = snapshot;
  if (label !== target.label || (target.version !== undefined && target.version !== version))
    return changed();
  if (!validVersion(target.kind, version))
    throw new DocumentError(
      "The item version could not be verified. Reload and try again.",
      "upstream_error",
    );
  return ok(mode, { target: { ...target, version }, termId });
}
