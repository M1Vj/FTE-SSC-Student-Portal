import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(__dirname, "../supabase/migrations");
const KEY_MIGRATION = join(MIGRATIONS, "20261003000301_admin_audit_entity_keys.sql");
/**
 * Every migration in the directory, so an audited table registered by a
 * LATER migration still reaches the keyless-table guard below. A hardcoded
 * two-file list would shrink that guard silently.
 */
const MIGRATION_FILES = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort();

function read(path: string): string {
  return readFileSync(path, "utf8");
}

/** Tables carrying an admin audit trigger, in migration order. */
function auditedTables(): string[] {
  // The trigger and its table are on separate lines, so the scan spans
  // newlines between them.
  const tables = MIGRATION_FILES.flatMap((file) =>
    [
      ...read(join(MIGRATIONS, file)).matchAll(
        /create trigger\s+(\w+)_admin_audit[\s\S]*?on\s+public\.(\w+)/g,
      ),
    ].map((match) => match[2] ?? ""),
  );
  expect(tables.length).toBeGreaterThan(0);
  return [...new Set(tables)];
}

/**
 * Column names per public table, read from the migrations that create them.
 * Only the leading identifier of a line counts as a column, so table-level
 * constraints (primary key, references, check) are never mistaken for one.
 */
function tableColumns(): Map<string, Set<string>> {
  const columns = new Map<string, Set<string>>();
  for (const file of ["20260926000001_core.sql", "20260928000003_meeting_management_fields.sql"]) {
    const source = read(join(MIGRATIONS, file));
    const blocks = [
      ...source.matchAll(/create table if not exists public\.(\w+) \(([\s\S]*?)\n\);/g),
    ];
    for (const [, table, body] of blocks) {
      if (!table || body === undefined) continue;
      const set = columns.get(table) ?? new Set<string>();
      for (const line of body.split("\n")) {
        const match = /^\s{2}([a-z_][a-z0-9_]*)\s+[a-z]/.exec(line);
        if (match?.[1]) set.add(match[1]);
      }
      columns.set(table, set);
    }
  }
  return columns;
}

describe("DAL4 audit entity keys migration", () => {
  it("maps every audited table that has no id column to its real key", () => {
    const columns = tableColumns();
    // academic_terms is audited by a later migration (20260929000003), so the
    // audited set spans every migration file, not just the trigger file.
    const keyless = auditedTables()
      .filter((table) => !columns.get(table)?.has("id"))
      .map((table) => ({
        table,
        keys: [...(columns.get(table) ?? [])].filter(
          (key) => key !== "council_id" || table === "site_settings",
        ),
      }))
      .sort((a, b) => a.table.localeCompare(b.table));
    // Guard premise: these are exactly the audited tables that key on
    // something other than `id`. A new keyless audited table fails here and
    // must then be added to the migration below.
    expect(keyless.map((entry) => entry.table)).toEqual([
      "expenses",
      "meeting_attendance",
      "site_settings",
    ]);
    expect(columns.get("expenses")?.has("receipt")).toBe(true);
    expect(columns.get("site_settings")?.has("council_id")).toBe(true);

    const migration = read(KEY_MIGRATION);
    for (const table of keyless) {
      expect(migration).toContain(`table_name = '${table.table}'`);
    }
    expect(migration).toContain("->> 'receipt'");
    expect(migration).toContain("->> 'council_id'");
  });

  it("still resolves the id column for every other audited table", () => {
    const migration = read(KEY_MIGRATION);
    expect(migration).toMatch(/else\s+coalesce\(\s*nullif\(btrim\(new_row ->> 'id'\), ''\)/);
    expect(migration).toContain(
      "public.admin_audit_entity_key(TG_TABLE_NAME, to_jsonb(NEW), to_jsonb(OLD))",
    );
    // The trigger must delegate, not re-inline the id-only expression.
    const insertBlock = migration.slice(migration.indexOf("insert into public.admin_audit_log"));
    expect(insertBlock).not.toMatch(/coalesce\(\s*\(to_jsonb\(NEW\) ->> 'id'\)/);
  });

  it("keeps a citizen's sender email out of the audit snapshots", () => {
    // The trigger snapshots whole rows, so the messages table would copy
    // sender_email into admin_audit_log, a second copy of personal data with
    // a different (append-only, service-role-only) reader set. History needs
    // the status and topic fields, never the address.
    const migration = read(KEY_MIGRATION);
    expect(migration).toContain("admin_audit_snapshot");
    const helper = migration.slice(
      migration.indexOf("create or replace function public.admin_audit_snapshot"),
      migration.indexOf("create or replace function public.capture_admin_audit"),
    );
    expect(helper).toContain("'sender_email'");
    // The trigger must route BOTH snapshots through the redacting helper.
    const trigger = migration.slice(
      migration.indexOf("create or replace function public.capture_admin_audit"),
    );
    expect(trigger).toContain("public.admin_audit_snapshot(TG_TABLE_NAME, to_jsonb(OLD))");
    expect(trigger).toContain("public.admin_audit_snapshot(TG_TABLE_NAME, to_jsonb(NEW))");
    // Key resolution must still see the real row, so it keeps the raw jsonb.
    expect(trigger).toContain(
      "public.admin_audit_entity_key(TG_TABLE_NAME, to_jsonb(NEW), to_jsonb(OLD))",
    );
  });

  it("keeps the append-only guard closed outside the backfill", () => {
    // The audit log rejects every UPDATE through its own trigger, so the
    // backfill must suspend that one trigger and restore it afterwards; a
    // migration that only updates rows would fail on any database that
    // actually holds pre-migration rows.
    const migration = read(KEY_MIGRATION);
    expect(migration).toContain("disable trigger admin_audit_log_reject_mutation");
    expect(migration).toContain("enable trigger admin_audit_log_reject_mutation");
    const disable = migration.indexOf("disable trigger admin_audit_log_reject_mutation");
    const firstUpdate = migration.indexOf("update public.admin_audit_log");
    const enable = migration.indexOf("enable trigger admin_audit_log_reject_mutation");
    expect(disable).toBeGreaterThan(-1);
    expect(firstUpdate).toBeGreaterThan(disable);
    expect(enable).toBeGreaterThan(firstUpdate);
  });

  it("backfills only null keys and only for the three mapped types", () => {
    const migration = read(KEY_MIGRATION);
    const updates = [...migration.matchAll(/update public\.admin_audit_log([\s\S]*?);/g)];
    expect(updates).toHaveLength(3);
    for (const [, body] of updates) {
      expect(body).toContain("where entity_id is null");
    }
    const backfilled = updates.map(([, body]) => body.match(/entity_type = '(\w+)'/)?.[1] ?? "");
    expect(backfilled.sort()).toEqual(["expenses", "meeting_attendance", "site_settings"]);
    // The attendance backfill must rebuild the composite key from both parts.
    const attendanceBackfill = updates.find(([, body]) =>
      body.includes("entity_type = 'meeting_attendance'"),
    )?.[1];
    expect(attendanceBackfill).toContain("->> 'meeting_id'");
    expect(attendanceBackfill).toContain("->> 'officer_id'");
    // The reason column constraint belongs to the DAL3a migration; this one
    // replaces the function only, so it must not drop or loosen that column.
    expect(read(join(MIGRATIONS, "20260929000003_audit_reason.sql"))).toContain(
      "check (char_length(reason) <= 500)",
    );
    expect(migration).not.toMatch(/drop column|drop constraint/);
    // reason decoding must survive the function replacement verbatim.
    expect(migration).toContain("convert_from(decode(reason_header, 'base64'), 'UTF8')");
  });
});
