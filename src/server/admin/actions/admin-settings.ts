"use server";

import "server-only";

import { revalidateAfterAdminChange } from "@/server/admin/revalidate";
import { getAdminStore } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { requireSuperAdmin } from "@/server/admin/permissions";
import { fail, type AdminResult } from "@/server/admin/result";
import type { AdminSettingsValue } from "@/server/admin/store";
import {
  parseAdminSettingsPatch,
  parseFormBoolean,
  parseFormData,
  parseReasonText,
} from "@/server/admin/validation";

/**
 * Saves the private admin settings (lane DAL3a). Super admin only: until
 * DAL3b adds officer roles, every signed-in env account is a super admin.
 */
export async function saveAdminSettingsAction(
  _previous: AdminResult<AdminSettingsValue> | null,
  formData: FormData,
): Promise<AdminResult<AdminSettingsValue>> {
  await requireSuperAdmin();
  const fields = parseFormData(formData, ["allowCorrections", "reason"]);
  if (!fields.ok) return fail("invalid_input", "Settings input is invalid.", fields.fieldErrors);
  const flag = parseFormBoolean(fields.value.allowCorrections, "allowCorrections");
  if (!flag.ok) return fail("invalid_input", "Settings input is invalid.", flag.fieldErrors);
  let reason: string | undefined;
  if (fields.value.reason !== undefined) {
    const checkedReason = parseReasonText(fields.value.reason);
    if (!checkedReason.ok)
      return fail("invalid_input", "Settings input is invalid.", checkedReason.fieldErrors);
    reason = checkedReason.value;
  }
  const checked = parseAdminSettingsPatch({ allowCorrections: flag.value });
  if (!checked.ok) return fail("invalid_input", "Settings input is invalid.", checked.fieldErrors);
  const guarded = await guardMutation("admin-settings");
  if (!guarded.ok) return guarded;
  const context = reason === undefined ? guarded.data : { ...guarded.data, reason };
  const result = await getAdminStore().saveAdminSettings(checked.value, context);
  if (!result.ok) return result;
  revalidateAfterAdminChange("settings");
  return result;
}
