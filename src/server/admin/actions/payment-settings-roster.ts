"use server";

import { PaymentError } from "@/domain/payments";
import { ROSTER_MAX_STUDENTS } from "@/domain/payments-up1";
import { settingsRosterFingerprint } from "@/domain/settings-roster-reuse";
import { changeCollection } from "@/server/payments/upgrade-store";
import { guardMutation } from "../guard";
import { fail, ok } from "../result";
import { loadRosterForSection, loadRosterSummaryForSection } from "../settings-roster-actions";
import { readSettingsRoster } from "../settings-roster-reader";

const namespace = "admin-payments-roster";

export async function loadSettingsRoster() {
  return loadRosterForSection(namespace, ROSTER_MAX_STUDENTS);
}

export async function loadSettingsRosterSummary() {
  return loadRosterSummaryForSection(namespace);
}

export async function importSettingsRoster(
  payableId: string,
  version: number,
  fingerprint: string,
) {
  const access = await guardMutation(namespace);
  if (!access.ok) return access;
  if (
    typeof payableId !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(payableId) ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    typeof fingerprint !== "string" ||
    !/^[0-9a-f]{64}$/.test(fingerprint)
  ) {
    return fail("invalid_input", "Open the payable and preview the Settings roster again.");
  }
  try {
    const roster = await readSettingsRoster(access.mode, ROSTER_MAX_STUDENTS);
    if (!roster.rows.length || fingerprint !== (await settingsRosterFingerprint(roster))) {
      return fail("conflict", "The Settings roster changed. Cancel and preview it again.");
    }
    const rows = roster.rows.map((row) => ({ ...row, program: "", year: "" }));
    await changeCollection(payableId, "roster", { version }, access.data.actor, rows);
    return ok(access.mode, null);
  } catch (error) {
    if (error instanceof PaymentError && error.status < 500) {
      return fail(error.status === 404 ? "not_found" : "conflict", error.message);
    }
    return fail(
      "upstream_error",
      "Could not confirm the roster was saved. Check the current roster before retrying.",
    );
  }
}
