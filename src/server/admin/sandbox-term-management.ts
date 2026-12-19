import type { AdminTerm, CreateTermInput, TermPatch } from "@/domain/terms";
import { termId, pickCurrentTerm, manilaTodayISO } from "@/domain/terms";
import { fail, ok, type AdminResult } from "./result";
import type { MutationCtx } from "./store";
import {
  parseTermCreation,
  parseTermEdit,
  termReasonFailure,
  termVersionFailure,
} from "./term-management";

type State = { terms: AdminTerm[]; adminSettings: { allowCorrections: boolean } };
type Audit = (
  ctx: MutationCtx,
  action: string,
  entity: string,
  id: string,
  before: unknown,
  after: unknown,
) => void;
type Operation = "create" | "update" | "publish" | "current" | "archive" | "restore";
const stamp = (previous?: string) =>
  new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
export function manageSandboxTerm(
  state: State,
  audit: Audit,
  op: Operation,
  id: string,
  input: CreateTermInput | TermPatch,
  ctx: MutationCtx,
): AdminResult<AdminTerm> {
  if (op === "create") {
    const checked = parseTermCreation(input as CreateTermInput, state.terms);
    if (!checked.ok) return fail("invalid_input", "Term input is invalid.", checked.fieldErrors);
    const nextId = termId(checked.value.academicYear, checked.value.semester);
    if (state.terms.some((term) => term.id === nextId))
      return fail("conflict", "This term identifier already exists. Review the term list.");
    const term: AdminTerm = {
      ...checked.value,
      id: nextId,
      isCurrent: false,
      isPublished: false,
      publicationStatus: "draft",
      updatedAt: stamp(),
    };
    state.terms.push(term);
    audit(ctx, "term.create", "academic_term", term.id, null, term);
    return ok("sandbox", structuredClone(term));
  }
  const current = state.terms.find((t) => t.id === id);
  if (!current) return fail("not_found", "Term was not found.");
  const conflict = termVersionFailure(current, ctx);
  if (conflict) return conflict;
  const before = structuredClone(current);
  const status = current.publicationStatus ?? (current.isPublished ? "published" : "archived");
  if (op === "current" && status !== "published")
    return fail("invalid_input", "Publish this term first.");
  if (op === "archive") {
    if (pickCurrentTerm(state.terms, manilaTodayISO())?.id === current.id)
      return fail(
        "invalid_input",
        "Set another published term as current before archiving this term.",
      );
    if (status === "archived") return fail("invalid_input", "This term is already archived.");
    const reason = termReasonFailure(ctx.reason);
    if (reason) return reason;
  }
  if (op === "publish" && status !== "draft")
    return fail("invalid_input", "Only a draft term can be published.");
  if (op === "restore" && status !== "archived")
    return fail("invalid_input", "Only an archived term can be restored.");
  if (op === "update") {
    if (status !== "draft") {
      if (!state.adminSettings.allowCorrections)
        return fail(
          "forbidden",
          "Enable corrections before changing a published or archived term.",
        );
      const reason = termReasonFailure(ctx.reason);
      if (reason) return reason;
    }
    const checked = parseTermEdit(input, current, state.terms);
    if (!checked.ok) return fail("invalid_input", "Term input is invalid.", checked.fieldErrors);
    Object.assign(current, checked.value);
  } else if (op === "current") {
    for (const term of state.terms)
      if (term.isCurrent && term.id !== id) {
        const old = structuredClone(term);
        term.isCurrent = false;
        term.updatedAt = stamp(term.updatedAt);
        audit(ctx, "term.current", "academic_term", term.id, old, term);
      }
    current.isCurrent = true;
  } else {
    current.publicationStatus = op === "archive" ? "archived" : "published";
    current.isPublished = current.publicationStatus === "published";
  }
  current.updatedAt = stamp(current.updatedAt);
  const auditActions = {
    create: "term.create",
    update: "term.update",
    publish: "term.publish",
    current: "term.current",
    archive: "term.archive",
    restore: "term.restore",
  };
  audit(ctx, auditActions[op], "academic_term", id, before, current);
  return ok("sandbox", structuredClone(current));
}
