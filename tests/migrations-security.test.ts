import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migrationDirectory = join(process.cwd(), "supabase", "migrations");
const migrations = readdirSync(migrationDirectory)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => ({
    file,
    sql: readFileSync(join(migrationDirectory, file), "utf8")
      .replace(/--[^\n]*/g, "")
      .toLowerCase(),
  }));
const allSql = migrations.map(({ sql }) => sql).join("\n");
const grants = migrations.map(({ file, sql }) => ({
  file,
  statements: [...sql.matchAll(/\bgrant\s+([^;]+);/g)].map((match) => match[1]),
}));
const adminAuditTables = [
  "projects",
  "expenses",
  "finance_documents",
  "official_records",
  "reports",
  "officers",
  "meetings",
  "meeting_attendance",
  "messages",
  "site_settings",
];
const applicationTables = [
  "councils",
  "academic_terms",
  "projects",
  "events",
  "officers",
  "meetings",
  "expenses",
  "finance_documents",
  "official_records",
  "reports",
  "messages",
  "site_settings",
  "admin_audit_log",
  "meeting_attendance",
];
const createdPublicTablesPattern = /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_]+)/g;

describe("migration security shape", () => {
  it("enables RLS for every created public table", () => {
    const tables = [...allSql.matchAll(createdPublicTablesPattern)].map((match) => match[1]);
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) {
      expect(allSql).toMatch(
        new RegExp(
          `\\balter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security\\s*;`,
        ),
      );
    }
  });

  it("discovers public tables with and without IF NOT EXISTS", () => {
    const sql =
      "create table public.direct_table (id text); create table if not exists public.guarded_table (id text);";
    const tables = [...sql.matchAll(createdPublicTablesPattern)].map((match) => match[1]);
    expect(tables).toEqual(["direct_table", "guarded_table"]);
  });

  it("explicitly revokes inherited access on every foundation table", () => {
    const foundation = migrations.find(({ file }) => file.endsWith("_core.sql"));
    const hardening = migrations.find(({ file }) => file.endsWith("_explicit_table_grants.sql"));
    expect(foundation).toBeDefined();
    expect(hardening).toBeDefined();
    const tables = [...(foundation?.sql ?? "").matchAll(createdPublicTablesPattern)].map(
      (match) => match[1],
    );
    const revoke =
      hardening?.sql.match(
        /\brevoke\s+all\s+on\s+table\s+([^;]+)\s+from\s+public,\s*anon,\s*authenticated,\s*service_role\s*;/,
      )?.[1] ?? "";
    for (const table of tables) expect(revoke).toContain(`public.${table}`);
  });

  it("never grants write privileges to anon or authenticated", () => {
    for (const { file, statements } of grants) {
      for (const statement of statements) {
        const targets = statement.match(/\bto\s+(.+)$/)?.[1] ?? "";
        if (!/\b(?:public|anon|authenticated)\b/.test(targets)) continue;
        expect(statement, file).not.toMatch(/\b(insert|update|delete|truncate|all)\b/);
      }
    }
  });

  it("limits service_role audit grants and rejects PUBLIC access to private tables", () => {
    for (const { file, statements } of grants) {
      for (const statement of statements) {
        const targets = statement.match(/\bto\s+(.+)$/)?.[1] ?? "";
        const grantsToPublic = /\bpublic\b/.test(targets);
        const touchesPrivateTable = /\bpublic\.(?:meeting_attendance|admin_audit_log)\b/.test(
          statement,
        );
        expect(grantsToPublic && touchesPrivateTable, file).toBe(false);

        const grantsToServiceRole = /\bservice_role\b/.test(targets);
        const grantsToAuditLog = /\bpublic\.admin_audit_log\b/.test(statement);
        if (grantsToServiceRole && grantsToAuditLog) {
          const onIndex = statement.search(/\bon\s+(?:table\s+)?/);
          const privileges = statement.slice(0, onIndex).trim();
          expect(targets.trim(), file).toBe("service_role");
          expect(statement, file).not.toMatch(/\bwith\s+grant\s+option\b/);
          expect(["select", "insert", "select, insert", "insert, select"], file).toContain(
            privileges,
          );
        }
      }
    }
  });

  it("keeps audit history private and append-only", () => {
    const audit = migrations.find(({ file }) => file.endsWith("_admin_audit_log.sql"))?.sql ?? "";
    expect(audit).toMatch(/create\s+table\s+if\s+not\s+exists\s+public\.admin_audit_log/);
    for (const column of [
      "id",
      "occurred_at",
      "actor",
      "action",
      "entity_type",
      "entity_id",
      '"before"',
      '"after"',
      "request_id",
    ]) {
      expect(audit).toContain(column);
    }
    expect(audit).toMatch(
      /alter\s+table\s+public\.admin_audit_log\s+enable\s+row\s+level\s+security/,
    );
    expect(audit).toMatch(
      /revoke\s+all\s+on\s+table\s+public\.admin_audit_log\s+from\s+public,\s*anon,\s*authenticated,\s*service_role/,
    );
    expect(audit).toMatch(
      /grant\s+select,\s*insert\s+on\s+table\s+public\.admin_audit_log\s+to\s+service_role/,
    );
    expect(audit).not.toMatch(
      /grant\s+[^;]*(?:update|delete|truncate)\s+on\s+table\s+public\.admin_audit_log/,
    );
    expect(audit).toMatch(/before\s+update\s+or\s+delete\s+on\s+public\.admin_audit_log/);
    expect(audit).not.toMatch(/create\s+policy\s+[^;]*on\s+public\.admin_audit_log/);
  });

  it("pins the search path of every declared function", () => {
    for (const { file, sql } of migrations) {
      const declarations = [
        ...sql.matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\s+public\.[a-z_]+\s*\([^)]*\)/g),
      ];
      for (const declaration of declarations) {
        const body = sql.slice(declaration.index, sql.indexOf("$$;", declaration.index) + 3);
        expect(body, file).toMatch(/\bset\s+search_path\s*=\s*''/);
      }
    }
  });

  it("keeps new meeting attendance private until an app contract exists", () => {
    const meeting =
      migrations.find(({ file }) => file.endsWith("_meeting_management_fields.sql"))?.sql ?? "";
    expect(meeting).toMatch(/foreign\s+key\s*\(meeting_id,\s*term_id\)/);
    expect(meeting).toMatch(/foreign\s+key\s*\(term_id,\s*officer_id\)/);
    expect(meeting).toMatch(
      /revoke\s+all\s+on\s+table\s+public\.meeting_attendance\s+from\s+public,\s*anon,\s*authenticated,\s*service_role/,
    );
    expect(meeting).not.toMatch(/grant\s+[^;]*to\s+(?:anon|authenticated)/);
  });

  it("defines a safe atomic audit trigger for every admin table", () => {
    const triggerMigration = migrations.find(
      ({ file }) => file === "20260928000004_admin_audit_triggers.sql",
    );
    expect(triggerMigration).toBeDefined();
    const sql = triggerMigration?.sql ?? "";

    expect(sql).toMatch(
      /create\s+or\s+replace\s+function\s+public\.capture_admin_audit\s*\(\s*\)\s+returns\s+trigger\s+language\s+plpgsql\s+security\s+definer\s+set\s+search_path\s*=\s*''/,
    );
    expect(sql).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.capture_admin_audit\s*\(\s*\)\s+from\s+public,\s*anon,\s*authenticated/,
    );
    for (const table of adminAuditTables) {
      expect(sql).toMatch(
        new RegExp(
          `drop\\s+trigger\\s+if\\s+exists\\s+${table}_admin_audit\\s+on\\s+public\\.${table}\\s*;\\s*create\\s+trigger\\s+${table}_admin_audit\\s+after\\s+insert\\s+or\\s+update\\s+or\\s+delete\\s+on\\s+public\\.${table}\\s+for\\s+each\\s+row\\s+execute\\s+function\\s+public\\.capture_admin_audit\\s*\\(\\s*\\)`,
        ),
      );
    }
  });

  it("captures request attribution and before/after row snapshots", () => {
    const sql =
      migrations.find(({ file }) => file === "20260928000004_admin_audit_triggers.sql")?.sql ?? "";
    expect(sql).toMatch(/current_setting\('request\.headers',\s*true\)::json/);
    expect(sql).toMatch(/exception\s+when\s+others\s+then\s+request_headers\s*:=\s*'\{\}'::json/);
    expect(sql).toContain("request_headers ->> 'x-admin-actor'");
    expect(sql).toContain("session_user::text");
    expect(sql).toContain("tg_table_name || '.' || lower(tg_op)");
    expect(sql).toMatch(
      /coalesce\s*\(\s*\(to_jsonb\(new\)\s*->>\s*'id'\)\s*,\s*\(to_jsonb\(old\)\s*->>\s*'id'\)\s*\)/,
    );
    expect(sql).toMatch(
      /case\s+when\s+tg_op\s+in\s+\('update',\s*'delete'\)\s+then\s+to_jsonb\(old\)\s+end/,
    );
    expect(sql).toMatch(
      /case\s+when\s+tg_op\s+in\s+\('insert',\s*'update'\)\s+then\s+to_jsonb\(new\)\s+end/,
    );
    expect(sql).toContain("request_headers ->> 'x-request-id'");
    expect(sql).toMatch(/return\s+coalesce\s*\(new,\s*old\)/);
  });

  it("keeps every 20260928 migration rerunnable by construction", () => {
    const datedMigrations = migrations.filter(({ file }) => /^20260928\d+_.+\.sql$/.test(file));
    expect(datedMigrations.length).toBeGreaterThan(0);

    for (const { file, sql } of datedMigrations) {
      expect(sql, file).not.toMatch(/\bcreate\s+table\s+(?!if\s+not\s+exists\b)/);
      expect(sql, file).not.toMatch(/\bcreate\s+(?:unique\s+)?index\s+(?!if\s+not\s+exists\b)/);
      expect(sql, file).not.toMatch(/\bcreate\s+function\b/);
      expect(sql, file).not.toMatch(/\badd\s+column\s+(?!if\s+not\s+exists\b)/);
      expect(sql, file).not.toMatch(
        /\bdrop\s+(?:table|index|function|trigger)\s+(?!if\s+exists\b)/,
      );

      const statements = sql
        .replace(/\bas\s+\$\$[\s\S]*?\$\$/g, "as $$body$$")
        .replace(/\bdo\s+\$\$[\s\S]*?\$\$/g, () => "do $$body$$")
        .split(";")
        .map((statement) => statement.trim())
        .filter(Boolean);
      const idempotentStatementForms = [
        /^create\s+table\s+if\s+not\s+exists\b/,
        /^create\s+(?:unique\s+)?index\s+if\s+not\s+exists\b/,
        /^alter\s+table\b[\s\S]*\badd\s+column\s+if\s+not\s+exists\b/,
        /^alter\s+table\b[\s\S]*\benable\s+row\s+level\s+security\b/,
        /^create\s+or\s+replace\s+function\b/,
        /^do\s+\$\$body\$\$$/,
        /^revoke\b/,
        /^grant\b/,
        /^drop\s+trigger\s+if\s+exists\b/,
        /^create\s+trigger\b/,
      ];
      for (const statement of statements) {
        expect(
          idempotentStatementForms.some((form) => form.test(statement)),
          `${file}: ${statement.slice(0, 90)}`,
        ).toBe(true);
      }

      const triggers = [
        ...sql.matchAll(
          /\bcreate\s+trigger\s+([a-z_]+)[\s\S]*?\bon\s+public\.([a-z_]+)\s+for\s+each\s+row/g,
        ),
      ];
      for (const trigger of triggers) {
        const beforeTrigger = sql.slice(0, trigger.index);
        expect(beforeTrigger, file).toMatch(
          new RegExp(
            `\\bdrop\\s+trigger\\s+if\\s+exists\\s+${trigger[1]}\\s+on\\s+public\\.${trigger[2]}\\s*;\\s*$`,
          ),
        );
      }
    }
  });

  it("makes DAL-2 write support idempotent without public write grants", () => {
    const migration = migrations.find(
      ({ file }) => file === "20260928000005_admin_write_support.sql",
    );
    expect(migration).toBeDefined();
    const sql = migration?.sql ?? "";

    for (const table of ["expenses", "official_records", "meeting_attendance"]) {
      const lookup = [...sql.matchAll(/\bdo\s+\$\$([\s\S]*?)\$\$\s*;/g)]
        .map((match) => match[1] ?? "")
        .find((body) => body.includes(table));
      expect(lookup, table).toContain("pg_constraint");
      expect(lookup, table).toContain("pg_attribute");
      expect(lookup, table).toMatch(new RegExp(`t\\.relname\\s*=\\s*'${table}'`));
      expect(lookup, table).toMatch(/attname\s*=\s*'status'/);
      expect(lookup, table).toMatch(/array_length\(c\.conkey,\s*1\)\s*=\s*1/);
      expect(lookup, table).toMatch(/for\s+constraint_name\s+in/);
      expect(lookup, table).toMatch(/order\s+by\s+c\.conname/);
      expect(lookup, table).not.toMatch(/\blimit\s+1\b/);
    }

    for (const column of [
      "expenses.void_reason",
      "expenses.voided_at",
      "officers.active",
      "messages.internal_notes",
    ]) {
      const [table, field] = column.split(".");
      expect(sql).toMatch(
        new RegExp(
          `alter\\s+table\\s+public\\.${table}\\s+add\\s+column\\s+if\\s+not\\s+exists\\s+${field}\\b`,
        ),
      );
    }
    expect(sql).toMatch(/status\s+in\s*\('approved',\s*'published',\s*'voided'\)/);
    expect(sql).toMatch(/status\s+in\s*\('published',\s*'archived',\s*'draft',\s*'needs review'\)/);
    expect(sql).toMatch(
      /status\s+in\s*\('present',\s*'absent',\s*'late',\s*'excused',\s*'unexcused'\)/,
    );
    expect(sql).toMatch(
      /create\s+or\s+replace\s+function\s+public\.admin_update_project\(p_project_id\s+text,\s*p_term_id\s+text,\s*p_patch\s+jsonb\)/,
    );
    expect(sql).toMatch(
      /details\s*=\s*coalesce\(project\.details,\s*'\{\}'::jsonb\)\s*\|\|\s*coalesce\(p_patch\s*->\s*'details',\s*'\{\}'::jsonb\)/,
    );
    expect(sql).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.admin_update_project\(text,\s*text,\s*jsonb\)\s+from\s+public,\s*anon,\s*authenticated/,
    );
    expect(sql).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.admin_update_project\(text,\s*text,\s*jsonb\)\s+to\s+service_role/,
    );
    expect(sql).toMatch(
      /create\s+or\s+replace\s+function\s+public\.admin_set_meeting_attendance\(p_meeting_id\s+text,\s*p_officer_id\s+text,\s*p_term_id\s+text,\s*p_status\s+text\)/,
    );
    expect(sql).toMatch(/select\s+officer\.active[\s\S]*?for\s+update/);
    expect(sql).toMatch(
      /on\s+conflict\s+\(meeting_id,\s*officer_id\)\s+do\s+update\s+set\s+status\s*=\s*excluded\.status/,
    );
    expect(sql).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.admin_set_meeting_attendance\(text,\s*text,\s*text,\s*text\)\s+from\s+public,\s*anon,\s*authenticated/,
    );
    expect(sql).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.admin_set_meeting_attendance\(text,\s*text,\s*text,\s*text\)\s+to\s+service_role/,
    );
    expect(sql).toMatch(
      /create\s+or\s+replace\s+function\s+public\.admin_add_message_note\s*\(p_message_id\s+text,\s*p_note\s+text\)/,
    );
    expect(sql).toMatch(/security\s+invoker\s+set\s+search_path\s*=\s*''/);
    expect(sql).toMatch(
      /select\s+coalesce\(message\.internal_notes,\s*'\[\]'::jsonb\)\s+into\s+current_notes[\s\S]*?for\s+update/,
    );
    expect(sql).toMatch(
      /jsonb_array_elements\(current_notes\)\s+as\s+note\(value\)[\s\S]*?jsonb_typeof\(note\.value\)\s*<>\s*'string'/,
    );
    expect(sql).toMatch(
      /set\s+internal_notes\s*=\s*current_notes\s*\|\|\s*jsonb_build_array\(btrim\(p_note\)\)/,
    );
    expect(sql).toMatch(
      /revoke\s+all\s+on\s+function\s+public\.admin_add_message_note\(text,\s*text\)\s+from\s+public,\s*anon,\s*authenticated/,
    );
    expect(sql).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.admin_add_message_note\(text,\s*text\)\s+to\s+service_role/,
    );
    expect(sql).toMatch(/message\.council_id\s*=\s*'fte-ssc'/);
    const functionDefinitions = [
      ...sql.matchAll(/create\s+or\s+replace\s+function[\s\S]*?as\s+\$\$([\s\S]*?)\$\$;/gi),
    ];
    expect(functionDefinitions).toHaveLength(3);
    for (const definition of functionDefinitions)
      expect(definition[0]).toMatch(/security\s+invoker\s+set\s+search_path\s*=\s*''/i);
    expect(sql).toMatch(/pg_get_constraintdef\(c\.oid\)\s+like\s+'%approved%'/i);
    expect(sql).toMatch(/pg_get_constraintdef\(c\.oid\)\s+like\s+'%absent%'/i);
    expect(sql).not.toMatch(/\bgrant\s+[^;]*\bto\s+(?:anon|authenticated|public)\b/);

    const tableGrants =
      migrations.find(({ file }) => file === "20260928000001_explicit_table_grants.sql")?.sql ?? "";
    const attendanceGrants =
      migrations.find(({ file }) => file === "20260928000003_meeting_management_fields.sql")?.sql ??
      "";
    expect(tableGrants).toMatch(
      /grant\s+select,\s*insert,\s*update,\s*delete\s+on\s+table[\s\S]*?public\.messages[\s\S]*?to\s+service_role/,
    );
    expect(attendanceGrants).toMatch(
      /grant\s+select,\s*insert,\s*update,\s*delete\s+on\s+table\s+public\.meeting_attendance\s+to\s+service_role/,
    );
  });

  it("labels the historical tables and points to release-based remote verification", () => {
    const transfer = readFileSync(
      join(process.cwd(), "docs", "SUPABASE-TRANSFER.md"),
      "utf8",
    ).toLowerCase();
    const checklist = transfer.match(/historical table inventory[^\n]*\n\n\(([^)]+)\)/)?.[1] ?? "";
    const listedTables = [...checklist.matchAll(/`([a-z_]+)`/g)].map((match) => match[1]);
    expect(listedTables).toEqual(applicationTables);
    expect(transfer).not.toMatch(/all \d+\s+application\s+tables/);
    expect(transfer).toContain("deployment.md#current-release-verification");
    expect(transfer).toContain("local-stack status, not remote schema verification");
    expect(transfer).toContain("<council-owner-email>");
    expect(transfer).toMatch(/\bwith\s+rls\s+enabled\b/);
    expect(transfer).not.toMatch(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  });

  it("keeps one release-inventory procedure separate from the historical baseline", () => {
    const deployment = readFileSync(join(process.cwd(), "docs/DEPLOYMENT.md"), "utf8");
    expect(deployment).toContain("### Current release verification");
    expect(deployment).toContain("reviewed release");
    expect(deployment).toContain("supabase/migrations/");
    expect(deployment).toContain("intended project's migration history");
    expect(deployment).toContain("catalog and security checks");
    expect(deployment).toContain("Historical baseline (2026-09-28)");
    for (const file of ["ADMIN-DATA.md", "BACKUP-RECOVERY.md"]) {
      const text = readFileSync(join(process.cwd(), "docs", file), "utf8");
      expect(text).toContain("DEPLOYMENT.md#current-release-verification");
    }
  });
});
