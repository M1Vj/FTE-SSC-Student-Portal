import { afterEach, expect, it, vi } from "vitest";
import { manageSandboxTerm } from "../src/server/admin/sandbox-term-management";
import { SupabaseAdminStore } from "../src/server/admin/supabase-store";
import { pickCurrentTerm, type AdminTerm } from "../src/domain/terms";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));
it("replaces the SQL guard under the lifecycle lock and retains CAS, reasons and grants", () => {
  const sql = readFileSync(
    new URL(
      "../supabase/migrations/20261024000001_effective_current_archive_guard.sql",
      import.meta.url,
    ),
    "utf8",
  );
  expect(sql.indexOf("pg_advisory_xact_lock")).toBeLessThan(sql.indexOf("decision_date :="));
  expect(sql).toContain("(clock_timestamp() at time zone 'Asia/Manila')::date");
  expect(sql).toContain("starts_on <= decision_date and ends_on >= decision_date");
  expect(sql).toContain("order by is_current desc, starts_on desc");
  expect(sql).toContain("current_term.id = effective_current_id");
  expect(sql).toContain("current_term.updated_at is distinct from p_expected_updated_at");
  expect(sql).toContain("char_length(reason) < 10");
  expect(sql).toContain(
    "grant execute on function public.admin_manage_term(text,text,timestamptz,jsonb) to service_role",
  );
});
const stamp = "2026-10-01T00:00:00.000Z";
const ctx = {
  actor: "test",
  requestId: "archive-test",
  expectedUpdatedAt: stamp,
  reason: "Term has been completed",
};
function term(id = "TERM-test", flagged = false): AdminTerm {
  return {
    id,
    academicYear: "2026-2027",
    semester: "First Semester",
    startsOn: "2026-10-01",
    endsOn: "2026-10-31",
    openingCents: 0,
    publicationStatus: "published",
    isPublished: true,
    isCurrent: flagged,
    updatedAt: stamp,
  };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it.each(["2026-09-30T16:00:00Z", "2026-10-15T12:00:00Z", "2026-10-31T15:59:59Z"])(
  "protects the effective date-current term at %s in sandbox and live preflight",
  async (now) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
    const current = term();
    const state = { terms: [current], adminSettings: { allowCorrections: false } };
    expect(
      pickCurrentTerm(state.terms, now.startsWith("2026-09") ? "2026-10-01" : "2026-10-31")?.id,
    ).toBe(current.id);
    expect(manageSandboxTerm(state, vi.fn(), "archive", current.id, {}, ctx)).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(current.publicationStatus).toBe("published");
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(new URL(String(input)).origin).toBe("https://archive.invalid");
        calls.push(init?.method ?? "GET");
        return Response.json([
          {
            id: current.id,
            academic_year: current.academicYear,
            name: current.semester,
            starts_on: current.startsOn,
            ends_on: current.endsOn,
            publication_status: "published",
            is_current: false,
            updated_at: stamp,
          },
        ]);
      }),
    );
    const store = new SupabaseAdminStore("https://archive.invalid", "synthetic-key");
    expect(await store.archiveTerm(current.id, ctx.reason, ctx)).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(calls).toEqual(["GET"]);
  },
);
it("protects explicit-current terms and permits date-current-looking terms when another term is flagged", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-15T00:00:00Z"));
  const current = term();
  const flagged = { ...term("TERM-other", true), startsOn: "2025-01-01", endsOn: "2025-12-31" };
  const state = { terms: [current, flagged], adminSettings: { allowCorrections: false } };
  expect(manageSandboxTerm(state, vi.fn(), "archive", flagged.id, {}, ctx)).toMatchObject({
    ok: false,
  });
  expect(manageSandboxTerm(state, vi.fn(), "archive", current.id, {}, ctx)).toMatchObject({
    ok: true,
  });
});
it("retains version/reason checks and permits noncurrent dates outside the inclusive window", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-31T16:00:00Z"));
  const current = term();
  const state = { terms: [current], adminSettings: { allowCorrections: false } };
  expect(
    manageSandboxTerm(
      state,
      vi.fn(),
      "archive",
      current.id,
      {},
      { ...ctx, expectedUpdatedAt: "2026-09-01T00:00:00Z" },
    ),
  ).toMatchObject({ ok: false, error: { code: "conflict" } });
  expect(
    manageSandboxTerm(state, vi.fn(), "archive", current.id, {}, { ...ctx, reason: "short" }),
  ).toMatchObject({ ok: false });
  expect(manageSandboxTerm(state, vi.fn(), "archive", current.id, {}, ctx)).toMatchObject({
    ok: true,
  });
});
it("protects create then publish by date without requiring the stored current flag", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-15T00:00:00Z"));
  const state = { terms: [] as AdminTerm[], adminSettings: { allowCorrections: false } };
  const created = manageSandboxTerm(
    state,
    vi.fn(),
    "create",
    "",
    {
      academicYear: "2026-2027",
      semester: "First Semester",
      startsOn: "2026-10-01",
      endsOn: "2026-10-31",
      openingCents: 0,
    },
    ctx,
  );
  if (!created.ok) throw new Error("create failed");
  const published = manageSandboxTerm(
    state,
    vi.fn(),
    "publish",
    created.data.id,
    {},
    { ...ctx, expectedUpdatedAt: created.data.updatedAt },
  );
  if (!published.ok) throw new Error("publish failed");
  expect(published.data.isCurrent).toBe(false);
  expect(
    manageSandboxTerm(
      state,
      vi.fn(),
      "archive",
      created.data.id,
      {},
      { ...ctx, expectedUpdatedAt: published.data.updatedAt },
    ),
  ).toMatchObject({ ok: false });
});
