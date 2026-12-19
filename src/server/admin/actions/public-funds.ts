"use server";

import "server-only";

import type { PublicFundsEditor } from "@/domain/public-funds";
import { getAdminStore } from "../get-store";
import { guardMutation } from "../guard";
import { publicFundsInputErrors } from "../public-funds";
import { fail, type AdminResult } from "../result";
import { revalidateAfterAdminChange } from "../revalidate";
import { parseFormData, parseMoneyText } from "../validation";

export async function savePublicFundsAction(
  form: FormData,
): Promise<AdminResult<PublicFundsEditor>> {
  const amounts = ["openingCents", "inflowCents", "committedCents", "spentOverrideCents"] as const;
  const fields = parseFormData(form, ["termId", "updatedAt", "spentMode", "spentNote", ...amounts]);
  if (!fields.ok)
    return fail("invalid_input", "Check the public funds fields.", fields.fieldErrors);
  const values = fields.value;
  const { termId, updatedAt, spentMode, spentNote } = values;
  if (spentMode !== "automatic" && spentMode !== "manual")
    return fail("invalid_input", "Choose a Spent mode.", { spentMode: "Choose a Spent mode." });
  if (spentMode === "automatic" && (spentNote || values.spentOverrideCents))
    return fail(
      "invalid_input",
      "Switch to Manual amount to enter a Spent amount or public note.",
      {
        spentMode: "Choose Manual amount to set a Spent override.",
      },
    );

  const monetaryErrors: Record<string, string> = {};
  function amount(field: (typeof amounts)[number]) {
    const result = parseMoneyText(values[field], field);
    if (result.ok) return result.value;
    Object.assign(monetaryErrors, result.fieldErrors);
    return 0;
  }
  const input = {
    termId,
    updatedAt,
    openingCents: amount("openingCents"),
    inflowCents: amount("inflowCents"),
    committedCents: amount("committedCents"),
    spentOverrideCents: spentMode === "manual" ? amount("spentOverrideCents") : null,
    spentNote: spentMode === "manual" ? (spentNote ?? null) : null,
  };
  const fieldErrors = { ...publicFundsInputErrors(input), ...monetaryErrors };
  if (Object.keys(fieldErrors).length)
    return fail("invalid_input", "Check the public funds fields.", fieldErrors);

  const guard = await guardMutation("admin-public-funds");
  if (!guard.ok) return guard;
  const store = getAdminStore();
  const current = await store.getCurrentTerm().catch(() => null);
  if (!current) return fail("upstream_error", "The current academic term could not be read.");
  if (current.id !== termId)
    return fail("forbidden", "Public funds can only be edited for the current term.");
  const result = await store.setPublicFunds(input, guard.data);
  if (result.ok) revalidateAfterAdminChange("finances");
  return result;
}
