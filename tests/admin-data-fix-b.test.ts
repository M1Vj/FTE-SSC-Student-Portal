import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";

const version = "2026-10-20T01:00:00Z";
const projectVersion = "2026-10-20T01:00:00.123456+00:00";
const nextProjectVersion = "2026-10-20T01:00:01.123456+00:00";
const ctx = { actor: "admin@example.test", requestId: "fix-b" };
const officer = {
  id: "OFF-test",
  name: "Test Officer",
  position: "Member",
  committee: "Executive",
  email: "",
  office_hours: "",
  active: true,
  updated_at: version,
};
function transport(
  options: {
    stale?: boolean;
    funds?: unknown[];
    expenses?: unknown[];
    missingProject?: boolean;
  } = {},
) {
  const project = {
    id: "PROJ-test",
    slug: "test",
    name: "Test",
    status: "Proposed",
    published: false,
    summary: "",
    details_public: false,
    card_meta_public: false,
    updated_at: projectVersion,
  };
  const projectAudit = vi.fn();
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").at(-1);
    let data: unknown = [];
    if (table === "academic_terms")
      data = [
        {
          id: "TERM-test",
          is_current: true,
          starts_on: "2000-01-01",
          ends_on: "2100-12-31",
          publication_status: "published",
          opening_cents: 10000,
        },
      ];
    if (table === "officers") {
      if (init?.method === "DELETE") data = options.stale ? [] : [{ id: officer.id }];
      else data = [{ ...officer, ...(init?.body ? JSON.parse(String(init.body)) : {}) }];
    }
    if (table === "term_funds")
      data = options.funds ?? [{ inflow_cents: 2000, committed_cents: 300 }];
    if (table === "expenses")
      data = (options.expenses ?? []).slice(Number(url.searchParams.get("offset") ?? 0));
    if (table === "projects" && !options.missingProject) {
      if (init?.method === "PATCH") {
        const expected = url.searchParams.get("updated_at");
        if (expected !== null && expected !== `eq.${project.updated_at}`) {
          return Response.json([]);
        }
        Object.assign(project, JSON.parse(String(init.body)), { updated_at: nextProjectVersion });
        projectAudit();
      }
      data = [project];
    }
    return new Response(JSON.stringify(data), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  const store = new SupabaseAdminStore("https://supabase.example.test", "test-key");
  vi.spyOn(store, "getAdminSettings").mockResolvedValue({ allowCorrections: true });
  return { store, fetchMock, project, projectAudit };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});

describe("fix B officer versions and term funds", () => {
  it("officer delete sends the version read from the live row and succeeds", async () => {
    const { store, fetchMock } = transport();
    const loaded = (await store.listOfficers())[0]!;
    expect(loaded.updatedAt).toBe(version);
    const read = fetchMock.mock.calls.find(([input]) => String(input).includes("/officers?"))!;
    expect(new URL(String(read[0])).searchParams.get("select")).toContain("updated_at");
    expect(
      await store.deleteEntity("officer", loaded.id, {
        ...ctx,
        expectedUpdatedAt: loaded.updatedAt,
        reason: "Duplicate officer entered.",
      }),
    ).toMatchObject({ ok: true });
    const deletion = fetchMock.mock.calls.find(([, init]) => init?.method === "DELETE")!;
    expect(new URL(String(deletion[0])).searchParams.get("updated_at")).toBe(`eq.${version}`);
  });
  it("stale officer delete conflicts instead of reporting an upstream error", async () => {
    const { store } = transport({ stale: true });
    expect(
      await store.deleteEntity("officer", officer.id, {
        ...ctx,
        expectedUpdatedAt: version,
        reason: "Duplicate officer entered.",
      }),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
  });
  it("officer update still succeeds without a version", async () => {
    const { store, fetchMock } = transport();
    expect(await store.updateOfficer(officer.id, { name: "Updated Officer" }, ctx)).toMatchObject({
      ok: true,
      data: { name: "Updated Officer", updatedAt: version },
    });
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")!;
    expect(new URL(String(patch[0])).searchParams.has("updated_at")).toBe(false);
  });
  it("sandbox officer reads and mutations return the current delete version", async () => {
    const store = new SandboxAdminStore();
    const created = await store.createOfficer(
      { name: "Test Officer", position: "Member", committee: "Executive", officeHours: "" },
      ctx,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("Expected officer");
    expect(created.data.updatedAt).toBeTruthy();
    expect((await store.listOfficers()).find((row) => row.id === created.data.id)?.updatedAt).toBe(
      created.data.updatedAt,
    );
    const updated = await store.updateOfficer(created.data.id, { name: "Updated Officer" }, ctx);
    expect(updated.ok).toBe(true);
    if (!updated.ok) throw new Error("Expected update");
    expect(updated.data.updatedAt).not.toBe(created.data.updatedAt);
    await store.saveAdminSettings({ allowCorrections: true }, ctx);
    expect(
      await store.deleteEntity("officer", created.data.id, {
        ...ctx,
        expectedUpdatedAt: created.data.updatedAt,
        reason: "Duplicate officer entered.",
      }),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(
      await store.deleteEntity("officer", created.data.id, {
        ...ctx,
        expectedUpdatedAt: updated.data.updatedAt,
        reason: "Duplicate officer entered.",
      }),
    ).toMatchObject({ ok: true });
  });
  it("adds an idempotent officer timestamp and before-update trigger", () => {
    const sql = readFileSync(
      new URL("../supabase/migrations/20261020000101_officer_updated_at.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain("add column if not exists updated_at timestamptz not null default now()");
    expect(sql).toContain("drop trigger if exists officers_touch_updated_at on public.officers");
    expect(sql).toMatch(
      /before update on public.officers\s+for each row execute function public.touch_updated_at\(\)/,
    );
  });
  it("finance summary uses the current term ledger", async () => {
    const { store, fetchMock } = transport();
    expect(await store.getFundsSummary()).toEqual({
      currency: "PHP",
      openingCents: 10000,
      inflowCents: 2000,
      spentCents: 0,
      committedCents: 300,
      availableCents: 11700,
    });
    const ledger = fetchMock.mock.calls.find(([input]) => String(input).includes("/term_funds?"))!;
    expect(new URL(String(ledger[0])).searchParams.get("term_id")).toBe("eq.TERM-test");
  });
  it("missing term funds uses zero inflow and commitments", async () => {
    const { store } = transport({ funds: [] });
    expect(await store.getFundsSummary()).toMatchObject({
      inflowCents: 0,
      committedCents: 0,
      availableCents: 10000,
    });
  });
  it("admin funds include Approved and Published expenses but exclude Voided expenses", async () => {
    const expense = {
      description: "Supplies",
      category: "Learning facilities",
      transacted_on: "2026-10-01",
      posted_on: null,
      file_path: null,
      void_reason: null,
      voided_at: null,
    };
    const { store } = transport({
      expenses: [
        { ...expense, receipt: "OR-2026-901", status: "Approved", amount_cents: 100 },
        { ...expense, receipt: "OR-2026-902", status: "Published", amount_cents: 200 },
        { ...expense, receipt: "OR-2026-903", status: "Voided", amount_cents: 400 },
      ],
    });
    expect(await store.getFundsSummary()).toMatchObject({ spentCents: 300, availableCents: 11400 });
  });
  it.each([{ detailsPublic: true }, { cardMetaPublic: true }])(
    "live visibility accepts one flag and leaves the other untouched: %j",
    async (patch) => {
      const { store, fetchMock } = transport();
      const result = await store.updateProjectVisibility("PROJ-test", patch, {
        ...ctx,
        expectedUpdatedAt: projectVersion,
      });
      const detailsChanged = "detailsPublic" in patch;
      expect(result).toMatchObject({
        ok: true,
        data: {
          detailsPublic: detailsChanged,
          cardMetaPublic: !detailsChanged,
          updatedAt: nextProjectVersion,
        },
      });
      const write = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")!;
      const params = new URL(String(write[0])).searchParams;
      expect(params.get("id")).toBe("eq.PROJ-test");
      expect(params.get("updated_at")).toBe(`eq.${projectVersion}`);
      expect(JSON.parse(String(write[1]?.body))).toEqual(
        detailsChanged ? { details_public: true } : { card_meta_public: true },
      );
    },
  );

  it.each([{ detailsPublic: true }, { cardMetaPublic: true }])(
    "live visibility keeps the newer row and emits no audit for stale %j",
    async (patch) => {
      const { store, project, projectAudit } = transport();
      const result = await store.updateProjectVisibility("PROJ-test", patch, {
        ...ctx,
        expectedUpdatedAt: version,
      });
      expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
      expect(project).toMatchObject({
        details_public: false,
        card_meta_public: false,
        updated_at: projectVersion,
      });
      expect(projectAudit).not.toHaveBeenCalled();
    },
  );

  it("live visibility requires a hide reason before writing and reports a stale hide as a conflict", async () => {
    const { store, fetchMock, project, projectAudit } = transport();
    project.details_public = true;
    const result = await store.updateProjectVisibility(
      "PROJ-test",
      { detailsPublic: false },
      {
        ...ctx,
        expectedUpdatedAt: projectVersion,
      },
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", fieldErrors: { reason: "Write at least 10 characters." } },
    });
    expect(
      await store.updateProjectVisibility(
        "PROJ-test",
        { detailsPublic: false },
        {
          ...ctx,
          expectedUpdatedAt: version,
        },
      ),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "GET"]);
    expect(project.details_public).toBe(true);
    expect(projectAudit).not.toHaveBeenCalled();
  });

  it("live visibility refuses a hide when the row changes after checking its reason", async () => {
    const { store, fetchMock, project, projectAudit } = transport();
    project.details_public = true;
    fetchMock.mockImplementationOnce(async () => {
      const snapshot = Response.json([project]);
      project.updated_at = nextProjectVersion;
      project.card_meta_public = true;
      return snapshot;
    });
    expect(
      await store.updateProjectVisibility(
        "PROJ-test",
        { detailsPublic: false },
        {
          ...ctx,
          reason: "Hide public details while they are under review.",
          expectedUpdatedAt: projectVersion,
        },
      ),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "PATCH", "GET"]);
    expect(project).toMatchObject({ details_public: true, card_meta_public: true });
    expect(projectAudit).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "live visibility names a missing project when setting visibility to %s",
    async (detailsPublic) => {
      const { store, projectAudit } = transport({ missingProject: true });
      expect(
        await store.updateProjectVisibility(
          "PROJ-test",
          { detailsPublic },
          {
            ...ctx,
            expectedUpdatedAt: projectVersion,
          },
        ),
      ).toMatchObject({
        ok: false,
        error: { code: "not_found", message: "Project was not found." },
      });
      expect(projectAudit).not.toHaveBeenCalled();
    },
  );

  it("live visibility names the project when the saved representation is unreadable", async () => {
    const { store, fetchMock } = transport();
    fetchMock.mockResolvedValueOnce(Response.json(null));
    expect(
      await store.updateProjectVisibility(
        "PROJ-test",
        { detailsPublic: true },
        {
          ...ctx,
          expectedUpdatedAt: projectVersion,
        },
      ),
    ).toMatchObject({
      ok: false,
      error: {
        code: "upstream_error",
        message: "The saved project could not be read. Contact the administrator.",
      },
    });
  });

  it.each(["detailsPublic", "cardMetaPublic"] as const)(
    "sandbox visibility accepts only %s, advances the stamp, and rejects a stale retry without auditing",
    async (flag) => {
      const store = new SandboxAdminStore();
      const project = (await store.listProjects())[0]!;
      await store.saveAdminSettings({ allowCorrections: true }, ctx);
      const saved = await store.correctEntity(
        "project",
        project.id,
        { summary: "Edited project summary." },
        {
          ...ctx,
          expectedUpdatedAt: project.updatedAt,
          reason: "Correct the project summary.",
        },
      );
      if (!saved.ok) throw new Error(saved.error.message);
      const other = flag === "detailsPublic" ? "cardMetaPublic" : "detailsPublic";
      const result = await store.updateProjectVisibility(
        project.id,
        { [flag]: false },
        {
          ...ctx,
          reason: "Temporarily hide public details.",
          expectedUpdatedAt: saved.data.updatedAt,
        },
      );
      if (!result.ok) throw new Error(result.error.message);
      const newStamp = result.data.updatedAt;
      expect(newStamp).toEqual(expect.any(String));
      expect(newStamp).not.toBe(saved.data.updatedAt);

      const audit = await store.listAudit(10);
      expect(audit[0]).toMatchObject({ action: "project.visibility", entityId: project.id });
      expect(
        await store.updateProjectVisibility(
          project.id,
          { [flag]: true },
          {
            ...ctx,
            expectedUpdatedAt: saved.data.updatedAt,
          },
        ),
      ).toMatchObject({ ok: false, error: { code: "conflict" } });
      expect(await store.listAudit(10)).toEqual(audit);
      const persisted = await store.getAdminProject(project.slug);
      expect(persisted).toMatchObject({
        [flag]: false,
        updatedAt: newStamp,
      });
      expect(persisted?.[other]).toBe(project[other]);
      expect(
        await store.updateProject(
          project.id,
          { summary: "Follow-up project edit." },
          {
            ...ctx,
            expectedUpdatedAt: newStamp,
          },
        ),
      ).toMatchObject(
        flag === "detailsPublic"
          ? { ok: true, data: { summary: "Follow-up project edit." } }
          : { ok: false, error: { code: "forbidden" } },
      );
    },
  );
});
