import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

const ctx = { actor: "admin@example.test", requestId: "request-terms" };

function stubSandboxEnv(): void {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_ANON_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
}

function resetSandbox(): void {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
}

async function getStore() {
  const { getAdminStore } = await import("@/server/admin/get-store");
  return getAdminStore();
}

describe("admin terms", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    stubSandboxEnv();
    resetSandbox();
  });

  it("adds a term (not current, not published)", async () => {
    const store = await getStore();
    const created = await store.createTerm(
      {
        academicYear: "2027-2028",
        semester: "First Semester",
        startsOn: "2027-08-09",
        endsOn: "2027-12-18",
        openingCents: 5000000,
      },
      ctx,
    );
    if (!created.ok) throw new Error(`Expected term creation: ${JSON.stringify(created)}`);

    expect(created.data).toMatchObject({
      id: "TERM-2027-2028-FIRST",
      academicYear: "2027-2028",
      isCurrent: false,
      isPublished: false,
    });
    const terms = await store.listTerms();
    expect(terms.map((term) => term.id)).toContain("TERM-2027-2028-FIRST");
  });

  it("rejects an overlapping term on startsOn", async () => {
    const store = await getStore();
    const result = await store.createTerm(
      {
        academicYear: "2026-2027",
        semester: "Second Semester",
        startsOn: "2026-11-01",
        endsOn: "2027-03-15",
        openingCents: 0,
      },
      ctx,
    );

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "invalid_input",
        fieldErrors: { startsOn: "These dates overlap AY 2026–2027 · First Semester." },
      },
    });
  });

  it("rejects a duplicate year and semester", async () => {
    const store = await getStore();
    const result = await store.createTerm(
      {
        academicYear: "2026-2027",
        semester: "First Semester",
        startsOn: "2027-08-09",
        endsOn: "2027-12-18",
        openingCents: 0,
      },
      ctx,
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { semester: expect.any(String) } },
    });
  });

  it("switches the current term with an audit entry", async () => {
    const store = await getStore();
    const created = await store.createTerm(
      {
        academicYear: "2027-2028",
        semester: "First Semester",
        startsOn: "2027-08-09",
        endsOn: "2027-12-18",
        openingCents: 5000000,
      },
      ctx,
    );
    if (!created.ok) throw new Error("Expected term creation.");
    const published = await store.publishTerm(created.data.id, {
      ...ctx,
      expectedUpdatedAt: created.data.updatedAt,
    });
    if (!published.ok) throw new Error("Expected term publish.");

    const switched = await store.setCurrentTerm(created.data.id, {
      ...ctx,
      expectedUpdatedAt: published.data.updatedAt,
    });
    expect(switched.ok).toBe(true);

    const terms = await store.listTerms();
    expect(terms.filter((term) => term.isCurrent).map((term) => term.id)).toEqual([
      created.data.id,
    ]);
    const current = await store.getCurrentTerm();
    expect(current.id).toBe(created.data.id);
    const audit = await store.listAudit(50);
    expect(
      audit.some((entry) => entry.action === "term.current" && entry.entityId === created.data.id),
    ).toBe(true);
  });

  it("refuses to make an unpublished term current", async () => {
    const store = await getStore();
    const created = await store.createTerm(
      {
        academicYear: "2027-2028",
        semester: "First Semester",
        startsOn: "2027-08-09",
        endsOn: "2027-12-18",
        openingCents: 5000000,
      },
      ctx,
    );
    if (!created.ok) throw new Error("Expected term creation.");

    const result = await store.setCurrentTerm(created.data.id, {
      ...ctx,
      expectedUpdatedAt: created.data.updatedAt,
    });
    expect(result).toMatchObject({ ok: false, error: { message: "Publish this term first." } });
  });

  it("keeps the public fixture current term with default data", async () => {
    const store = await getStore();
    const { CURRENT_TERM_ID } = await import("@/domain/public-board-fixture");
    const current = await store.getCurrentTerm();
    expect(current.id).toBe(CURRENT_TERM_ID);
  });

  it("funds the summary opening from the current term", async () => {
    const store = await getStore();
    const { FUNDS } = await import("@/domain/fixture");
    const current = await store.getCurrentTerm();
    expect(current.openingCents).toBe(FUNDS.openingCents);
    const summary = await store.getFundsSummary();
    expect(summary.openingCents).toBe(FUNDS.openingCents);
    expect(summary.availableCents).toBe(
      summary.openingCents + summary.inflowCents - summary.spentCents - summary.committedCents,
    );
  });

  it("labels terms for the shell", async () => {
    const { termLabel, termShortLabel } = await import("@/domain/terms");
    expect(termLabel({ academicYear: "2026-2027", semester: "First Semester" })).toBe(
      "AY 2026–2027 · First Semester",
    );
    expect(termShortLabel({ academicYear: "2026-2027", semester: "First Semester" })).toBe(
      "1st Sem · 2026–27",
    );
    expect(termShortLabel({ academicYear: "2025-2026", semester: "Second Semester" })).toBe(
      "2nd Sem · 2025–26",
    );
    expect(termShortLabel({ academicYear: "2025-2026", semester: "Midyear" })).toBe(
      "Midyear · 2025–26",
    );
  });

  it("resolves the supabase current term with is_current first", async () => {
    const { resolveSupabaseCurrentTermId } = await import("@/domain/supabase-board-repository");
    const rows = [
      {
        id: "TERM-A",
        publication_status: "published",
        starts_on: "2026-08-01",
        ends_on: "2026-12-19",
        is_current: false,
      },
      {
        id: "TERM-B",
        publication_status: "published",
        starts_on: "2026-06-01",
        ends_on: "2026-07-31",
        is_current: true,
      },
    ];
    expect(resolveSupabaseCurrentTermId(rows, "2026-09-29")).toBe("TERM-B");
    expect(resolveSupabaseCurrentTermId([rows[0]], "2026-09-29")).toBe("TERM-A");
    expect(resolveSupabaseCurrentTermId([rows[0]], "2027-05-01")).toBe(null);
  });

  it("reads the current term live with is_current first", async () => {
    const currentRow = {
      id: "TERM-2027-2028-FIRST",
      council_id: "fte-ssc",
      slug: "ay-2027-2028-first-semester",
      academic_year: "2027-2028",
      name: "First Semester",
      starts_on: "2027-08-09",
      ends_on: "2027-12-18",
      publication_status: "published",
      is_current: true,
      opening_cents: 5000000,
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/academic_terms"))
        return new Response(JSON.stringify([currentRow]), { status: 200 });
      return new Response("[]", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const current = await store.getCurrentTerm();
    expect(current).toMatchObject({
      id: "TERM-2027-2028-FIRST",
      openingCents: 5000000,
      isCurrent: true,
      isPublished: true,
    });
    const lookup = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(lookup.searchParams.get("select")).toBe("*");
    expect(lookup.searchParams.has("starts_on")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to the date rule when no term is flagged", async () => {
    const today = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Manila" }));
    const iso = (shift: number) => {
      const shifted = new Date(today);
      shifted.setDate(shifted.getDate() + shift);
      return shifted.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
    };
    const row = {
      id: "TERM-2026-2027-FIRST",
      council_id: "fte-ssc",
      slug: "ay-2026-2027-first-semester",
      academic_year: "2026-2027",
      name: "First Semester",
      starts_on: iso(-30),
      ends_on: iso(30),
      publication_status: "published",
      is_current: false,
      opening_cents: 12000000,
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/academic_terms")) {
        return new Response(JSON.stringify([row]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { SupabaseAdminStore } = await import("@/server/admin/supabase-store");
    const store = new SupabaseAdminStore("https://example.supabase.co", "service-role-test-key");

    const current = await store.getCurrentTerm();
    expect(current.id).toBe("TERM-2026-2027-FIRST");
  });
});

describe("term actions", () => {
  it("denies term writes without an admin session", async () => {
    const { createTermAction } = await import("@/server/admin/actions/terms");
    const form = new FormData();
    form.set("academicYear", "2027-2028");
    form.set("semester", "First Semester");
    form.set("startsOn", "2027-08-09");
    form.set("endsOn", "2027-12-18");
    form.set("opening", "50000.00");

    const result = await createTermAction(null, form);
    expect(result).toMatchObject({ ok: false, error: { code: "unauthorized" } });
  });
});
