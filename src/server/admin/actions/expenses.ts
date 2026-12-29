"use server";

import "server-only";
import { createHash } from "node:crypto";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import type { AdminExpense } from "@/domain/admin-data";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { getAdminAccess } from "@/server/admin/permissions";
import { fail, ok, type AdminResult } from "@/server/admin/result";
import {
  parseCreateExpense,
  parseExpensePatch,
  parseFormData,
  parseId,
  parseMoneyText,
  parseVoidExpenseInput,
  normalizeExpectedUpdatedAt,
} from "@/server/admin/validation";

function revalidateExpenses(): void {
  revalidateAfterAdminChange("finances");
}

export async function checkExpenseReceiptAction(
  receipt: string,
  expectedTermId: string,
): Promise<AdminResult<AdminExpense | null>> {
  const term = parseId(expectedTermId, 128);
  if (!term.ok || typeof receipt !== "string" || !/^OR-\d{4}-\d{3}$/.test(receipt))
    return fail("invalid_input", "Review the receipt number and academic term.");
  const access = await getAdminAccess();
  if (!access.sections.includes("finances"))
    return fail("forbidden", "Your account cannot view expenses.");
  try {
    const store = getAdminStore();
    if ((await store.getCurrentTerm()).id !== term.value)
      return fail("conflict", "The current term changed. Check the receipt in the original term.");
    return ok(store.mode, await store.getExpenseByReceipt(term.value, receipt));
  } catch {
    return fail("upstream_error", "The receipt could not be checked. Try the check again.");
  }
}

function expenseRequestId(key: unknown) {
  if (
    typeof key !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)
  )
    return null;
  return "expense:" + createHash("sha256").update(key).digest("hex");
}

// A receipt number alone never authorizes a historical lookup. Only the
// original actor with the private attempt key can recover the receipt.
export async function checkExpenseCreationAction(
  creationKey: string,
  expectedTermId: string,
): Promise<AdminResult<{ receipt: string } | null>> {
  const term = parseId(expectedTermId, 128);
  const requestId = expenseRequestId(creationKey);
  if (!term.ok || !requestId) return fail("invalid_input", "Review the expense attempt and term.");
  const guarded = await guardMutation("admin-expenses");
  if (!guarded.ok) return guarded;
  return getAdminStore().checkExpenseCreation({
    actor: guarded.data.actor,
    requestId,
    expectedTermId: term.value,
  });
}

export async function createExpenseAction(
  _previous: AdminResult<AdminExpense> | null,
  formData: FormData,
): Promise<AdminResult<AdminExpense>> {
  const fields = parseFormData(formData, [
    "receipt",
    "description",
    "category",
    "transactedOn",
    "amount",
    "filePath",
    "creationKey",
    "expectedTermId",
  ]);
  if (!fields.ok) return fail("invalid_input", "Expense input is invalid.", fields.fieldErrors);
  const term = parseId(fields.value.expectedTermId, 128);
  if (!term.ok) return fail("invalid_input", "Reload Finances and review the academic term.");
  const requestId = expenseRequestId(fields.value.creationKey);
  if (fields.value.creationKey !== undefined && !requestId)
    return fail("invalid_input", "The expense attempt is invalid.");
  const amount = parseMoneyText(fields.value.amount, "amount");
  if (!amount.ok) return fail("invalid_input", "Expense amount is invalid.", amount.fieldErrors);
  const candidate = Object.create(null) as Record<string, unknown>;
  for (const field of ["receipt", "description", "category", "transactedOn", "filePath"] as const) {
    if (Object.hasOwn(fields.value, field)) candidate[field] = fields.value[field];
  }
  candidate.amountCents = amount.value;
  const checked = parseCreateExpense(
    candidate,
    typeof candidate.category === "string" ? [candidate.category] : [],
  );
  if (!checked.ok) return fail("invalid_input", "Expense input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-expenses");
  if (!guarded.ok) return guarded;
  const store = getAdminStore();
  if (requestId) {
    const prior = await store.checkExpenseCreation({
      actor: guarded.data.actor,
      requestId,
      expectedTermId: term.value,
    });
    if (!prior.ok) return prior;
    if (prior.data)
      return fail(
        "conflict",
        "This attempt already logged an expense. Check the receipt before continuing.",
      );
  }
  const result = await store.createExpense(checked.value, {
    ...guarded.data,
    ...(requestId ? { requestId } : {}),
    expectedTermId: term.value,
  });
  if (result.ok) revalidateExpenses();
  return result;
}

export async function updateExpenseAction(
  _previous: AdminResult<AdminExpense> | null,
  formData: FormData,
): Promise<AdminResult<AdminExpense>> {
  const fields = parseFormData(formData, [
    "receipt",
    "originalReceipt",
    "description",
    "category",
    "transactedOn",
    "amount",
    "expectedUpdatedAt",
  ]);
  if (!fields.ok) return fail("invalid_input", "Expense input is invalid.", fields.fieldErrors);
  const receipt = parseId(fields.value.originalReceipt ?? fields.value.receipt, 11);
  if (!receipt.ok) return fail("invalid_input", "Receipt number is invalid.", receipt.fieldErrors);
  const patch = Object.create(null) as Record<string, unknown>;
  if (fields.value.originalReceipt !== undefined && fields.value.receipt !== receipt.value)
    patch.receipt = fields.value.receipt;
  for (const field of ["description", "category", "transactedOn"] as const) {
    if (Object.hasOwn(fields.value, field)) patch[field] = fields.value[field];
  }
  if (Object.hasOwn(fields.value, "amount")) {
    const amount = parseMoneyText(fields.value.amount, "amount");
    if (!amount.ok) return fail("invalid_input", "Expense amount is invalid.", amount.fieldErrors);
    patch.amountCents = amount.value;
  }
  const checked = parseExpensePatch(
    patch,
    typeof patch.category === "string" ? [patch.category] : [],
    true,
  );
  if (!checked.ok) return fail("invalid_input", "Expense input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-expenses");
  if (!guarded.ok) return guarded;
  // Lane DAL2 item E1: edits carry the rendered version ("" counts as
  // missing); the store conflicts on stale stamps.
  const version = normalizeExpectedUpdatedAt(fields.value.expectedUpdatedAt);
  const result = await getAdminStore().updateExpense(receipt.value, checked.value, {
    ...guarded.data,
    ...(version !== undefined ? { expectedUpdatedAt: version } : {}),
  });
  if (result.ok) {
    revalidateExpenses();
    if (result.data.receipt !== receipt.value) revalidateAfterAdminChange("projects");
  }
  return result;
}

export async function publishExpenseAction(
  _previous: AdminResult<AdminExpense> | null,
  formData: FormData,
): Promise<AdminResult<AdminExpense>> {
  const fields = parseFormData(formData, ["receipt", "expectedUpdatedAt", "expectedTermId"]);
  if (!fields.ok) return fail("invalid_input", "Receipt number is invalid.", fields.fieldErrors);
  const receipt = parseId(fields.value.receipt, 11);
  if (!receipt.ok) return fail("invalid_input", "Receipt number is invalid.", receipt.fieldErrors);
  const term = parseId(fields.value.expectedTermId, 128);
  if (!term.ok) return fail("invalid_input", "Review the academic term before publishing.");
  const guarded = await guardMutation("admin-expenses");
  if (!guarded.ok) return guarded;
  const store = getAdminStore();
  const current = await store.getCurrentTerm().catch(() => null);
  if (!current) return fail("upstream_error", "The current academic term could not be read.");
  if (current.id !== term.value)
    return fail("conflict", "The academic term changed. Reload and review before publishing.");
  // The store must still check both guards in case the term or row changes after this read.
  const version = normalizeExpectedUpdatedAt(fields.value.expectedUpdatedAt);
  const result = await store.publishExpense(receipt.value, {
    ...guarded.data,
    expectedTermId: term.value,
    ...(version !== undefined ? { expectedUpdatedAt: version } : {}),
  });
  if (result.ok) revalidateExpenses();
  return result;
}

export async function voidExpenseAction(
  _previous: AdminResult<AdminExpense> | null,
  formData: FormData,
): Promise<AdminResult<AdminExpense>> {
  const fields = parseFormData(formData, ["receipt", "reason", "expectedUpdatedAt"]);
  if (!fields.ok)
    return fail("invalid_input", "Expense void input is invalid.", fields.fieldErrors);
  const checked = parseVoidExpenseInput({
    receipt: fields.value.receipt,
    reason: fields.value.reason,
  });
  if (!checked.ok)
    return fail("invalid_input", "Expense void input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-expenses");
  if (!guarded.ok) return guarded;
  // Lane DAL2 item E1: voiding carries the rendered version.
  const version = normalizeExpectedUpdatedAt(fields.value.expectedUpdatedAt);
  const result = await getAdminStore().voidExpense(checked.value.receipt, checked.value.reason, {
    ...guarded.data,
    reason: checked.value.reason,
    ...(version !== undefined ? { expectedUpdatedAt: version } : {}),
  });
  if (result.ok) revalidateExpenses();
  return result;
}
