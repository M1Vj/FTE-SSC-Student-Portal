import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Lane DAL4 cross-lane pin (round-9 data HIGH1): the live site-settings
 * compare-and-swap in src/server/admin/supabase-store.ts predicates on
 * updated_at and trusts the database to mint a NEWER stamp on every write.
 * The only trigger that moves site_settings.updated_at lives in ANOTHER
 * lane's migration (20261003000201_footer_statement.sql). If that trigger
 * stops advancing the stamp, every settings save reports a write it already
 * committed as failed. This pin fails loudly at that point instead. It reads
 * migration text only and changes no behaviour.
 */

const SITE_SETTINGS_TOUCH_TRIGGER =
  /create\s+trigger\s+\w*site_settings\w*\s+before\s+update\s+on\s+public\.site_settings/;

/**
 * An assignment that moves the stamp forward: the shared clock, or a
 * strictly-greater arithmetic bump over the value already stored.
 */
const ADVANCING_STAMP =
  /new\.updated_at\s*:=\s*(?:clock_timestamp\(\)|greatest\s*\(\s*clock_timestamp\(\))/;

const STAMP_ASSIGNMENT = /new\.updated_at\s*:=\s*[^;]+;/g;

function migrationFiles(): { file: string; sql: string }[] {
  const dir = join(process.cwd(), "supabase", "migrations");
  return readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => ({ file, sql: readFileSync(join(dir, file), "utf8").toLowerCase() }));
}

/**
 * True when the corpus keeps a site_settings before-update trigger and every
 * stamp assignment in the migrations that own such a trigger advances it.
 *
 * The check is scoped per migration on purpose. Matching the assignment across
 * the whole corpus would let an unrelated trigger satisfy the pin, which is
 * how an earlier version of this test became a test that could never fail.
 */
function advancingSiteSettingsTriggerHolds(migrations: { file: string; sql: string }[]): boolean {
  const owners = migrations.filter((migration) => SITE_SETTINGS_TOUCH_TRIGGER.test(migration.sql));
  if (owners.length === 0) return false;
  return owners.every((owner) => {
    const assignments = owner.sql.match(STAMP_ASSIGNMENT);
    if (!assignments || assignments.length === 0) return false;
    return assignments.every((assignment) => ADVANCING_STAMP.test(assignment));
  });
}

describe("DAL4 site-settings version trigger pin", () => {
  const migrations = migrationFiles();

  it("keeps a before-update trigger that advances site_settings.updated_at", () => {
    expect(advancingSiteSettingsTriggerHolds(migrations)).toBe(true);
  });

  it("refuses the exact regressions it exists to catch", () => {
    // The assignment replaced by an echo of the old stamp: the committed write
    // would then look like a conflict forever.
    const echo = migrations.map((migration) => ({
      ...migration,
      sql: migration.sql.replace(
        /new\.updated_at\s*:=\s*greatest\([^;]+;/,
        "new.updated_at := old.updated_at;",
      ),
    }));
    expect(advancingSiteSettingsTriggerHolds(echo)).toBe(false);

    // The trigger itself dropped: nothing advances the stamp any more.
    const withoutTrigger = migrations.map((migration) => ({
      ...migration,
      sql: migration.sql.replace(SITE_SETTINGS_TOUCH_TRIGGER, "drop trigger if exists gone"),
    }));
    expect(advancingSiteSettingsTriggerHolds(withoutTrigger)).toBe(false);

    // A corpus with no such trigger at all must not pass by default.
    expect(advancingSiteSettingsTriggerHolds([])).toBe(false);
  });
});
