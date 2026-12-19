import "server-only";

import {
  isPublicSpentNote,
  MAX_PUBLIC_FUNDS_CENTS,
  NEGATIVE_PUBLIC_BALANCE,
  type PublicFundsEdit,
} from "@/domain/public-funds";
import { fail } from "./result";
import { isProjectVisibilityVersion, parseId } from "./validation";

export function publicFundsInputErrors(input: PublicFundsEdit): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!parseId(input.termId, 128).ok) errors.termId = "The academic term is invalid.";
  if (!isProjectVisibilityVersion(input.updatedAt))
    errors.updatedAt = "Reload Finances to get the latest public funds.";
  for (const field of [
    "openingCents",
    "inflowCents",
    "committedCents",
    "spentOverrideCents",
  ] as const) {
    const amount = input[field];
    if (field === "spentOverrideCents" && amount === null) continue;
    if (
      amount === null ||
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      amount > MAX_PUBLIC_FUNDS_CENTS
    )
      errors[field] = "Enter an amount from ₱0 to ₱100,000,000.00.";
  }
  if (
    (input.spentOverrideCents === null && input.spentNote !== null) ||
    (input.spentOverrideCents !== null && !isPublicSpentNote(input.spentNote))
  )
    errors.spentNote = "Enter a public note of 1–200 characters on one line.";
  return errors;
}

export function negativePublicBalance() {
  return fail("invalid_input", NEGATIVE_PUBLIC_BALANCE, {
    availableCents: NEGATIVE_PUBLIC_BALANCE,
  });
}

export function publicFundsConflict() {
  return fail("conflict", "Public funds changed. Reload Finances and review the latest amounts.");
}
