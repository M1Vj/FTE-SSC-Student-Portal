import "server-only";

import { guardMutation } from "./guard";
import { fail, ok } from "./result";
import { readSettingsRoster } from "./settings-roster-reader";
import type { SettingsRoster, SettingsRosterSummary } from "@/domain/settings-roster-reuse";

type RosterNamespace = "admin-event-attendance-roster" | "admin-payments-roster";

export async function loadRosterForSection(namespace: RosterNamespace, limit: number) {
  const access = await guardMutation(namespace);
  if (!access.ok) return access;
  try {
    return ok<SettingsRoster>(access.mode, await readSettingsRoster(access.mode, limit));
  } catch {
    return fail("upstream_error", "Could not load the Settings roster. Try again.");
  }
}

export async function loadRosterSummaryForSection(namespace: RosterNamespace) {
  const result = await loadRosterForSection(namespace, 0);
  if (!result.ok) return result;
  const { count, updatedAt } = result.data;
  return ok<SettingsRosterSummary>(result.mode, { count, updatedAt });
}
