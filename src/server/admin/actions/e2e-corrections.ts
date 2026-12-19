"use server";

import "server-only";

import { fail, type AdminResult } from "@/server/admin/result";
import type { AdminSettingsValue } from "@/server/admin/store";
import { parseFormBoolean, parseFormData, parseReasonText } from "@/server/admin/validation";
import { isCorrectionsE2ESandbox } from "../e2e-test-mode";
import { saveAdminSettingsAction } from "./admin-settings";

/** Test-only adapter; the actual write still goes through the guarded settings action. */
export async function setCorrectionsForE2EAction(
  formData: FormData,
): Promise<AdminResult<AdminSettingsValue>> {
  if (!isCorrectionsE2ESandbox()) {
    return fail("forbidden", "This test control is available only in the local e2e sandbox.");
  }
  const fields = parseFormData(formData, ["allowCorrections", "reason"]);
  if (!fields.ok) return fail("invalid_input", "Settings input is invalid.", fields.fieldErrors);
  const allowCorrections = parseFormBoolean(fields.value.allowCorrections, "allowCorrections");
  if (!allowCorrections.ok)
    return fail("invalid_input", "Settings input is invalid.", allowCorrections.fieldErrors);
  const reason = parseReasonText(fields.value.reason);
  if (!reason.ok) return fail("invalid_input", "A valid reason is required.", reason.fieldErrors);

  return saveAdminSettingsAction(null, formData);
}

/** Form-compatible server action that makes a failed test control visibly fail. */
export async function submitCorrectionsForE2EAction(formData: FormData): Promise<void> {
  const result = await setCorrectionsForE2EAction(formData);
  if (!result.ok) throw new Error(result.error.message);
}
