import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createProjectAction } from "@/server/admin/actions/projects";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { getAdminStore } from "@/server/admin/get-store";
import { NewProjectDialog } from "@/components/admin/projects/list/new-project-dialog";
import { eventPublishToastCopy } from "@/components/admin/events/event-editor-helpers";

vi.mock("server-only", () => ({}));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: vi.fn() }));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({
    ok: true,
    data: { actor: "editor", requestId: crypto.randomUUID() },
  }),
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useToast: () => vi.fn(),
  useUnsavedChangesGuard: vi.fn(),
}));

const key = "205461eb-28b2-43f6-900c-86461c5ff241";
const sandbox = new SandboxAdminStore();
function submit(expectedTermId: string, changes: Record<string, string> = {}) {
  const data = new FormData();
  for (const [field, value] of Object.entries({
    name: "Campus Garden",
    status: "Proposed",
    published: "false",
    expectedTermId,
    creationKey: key,
    ...changes,
  }))
    data.set(field, value);
  return createProjectAction(null, data);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T10:00:00Z"));
  vi.mocked(getAdminStore).mockReturnValue(sandbox);
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("reviewed project creation", () => {
  it.skipIf(!process.env.FTE_JSDOM_MODULE)(
    "keeps the reviewed term and recovers a lost action response after reopening",
    async () => {
      const jsdom = process.env.FTE_JSDOM_MODULE!;
      const { JSDOM } = await import(/* @vite-ignore */ jsdom);
      const win: Window & typeof globalThis = new JSDOM('<div id="root"></div>', {
        url: "https://test.invalid/admin/projects",
      }).window;
      for (const name of [
        "window",
        "document",
        "HTMLElement",
        "HTMLInputElement",
        "FormData",
        "Event",
        "getComputedStyle",
      ] as const)
        vi.stubGlobal(name, win[name]);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      win.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      win.HTMLDialogElement.prototype.close = function () {
        this.open = false;
      };
      const { createRoot } = await import("react-dom/client");
      const root = createRoot(document.getElementById("root")!);
      const { id } = await sandbox.getCurrentTerm();
      const before = await sandbox.listProjects();
      const render = (termId: string) =>
        act(async () =>
          root.render(
            createElement(NewProjectDialog, {
              open: true,
              term: { id: termId, label: termId },
              onOpenChange: vi.fn(),
            }),
          ),
        );
      const fill = async () => {
        const name = document.querySelector<HTMLInputElement>("#new-project-name")!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
            name,
            "Campus Garden",
          );
          name.dispatchEvent(new win.Event("input", { bubbles: true }));
          document.querySelector<HTMLInputElement>('input[value="Proposed"]')!.click();
        });
      };
      const send = () => act(async () => document.querySelector("form")!.requestSubmit());
      const create = sandbox.createProject.bind(sandbox);
      const spy = vi.spyOn(sandbox, "createProject").mockImplementationOnce(async (...args) => {
        await create(...args);
        throw new Error("response dropped");
      });
      try {
        await render(id);
        await fill();
        await render("changed");
        await send();
        expect(await sandbox.listProjects()).toHaveLength(before.length + 1);
        expect(document.body.textContent).toContain("Retry here");
        expect(document.querySelector<HTMLInputElement>("#new-project-name")?.value).toBe(
          "Campus Garden",
        );
        expect(win.sessionStorage.length).toBe(1);
        await act(async () => root.render(null));
        await render(id);
        await fill();
        await send();
        expect(push).toHaveBeenCalledWith("/admin/projects/campus-garden/edit");
        expect(win.sessionStorage.length).toBe(0);
        expect(await sandbox.listProjects()).toHaveLength(before.length + 1);
      } finally {
        spy.mockRestore();
        await act(async () => root.unmount());
        win.close();
      }
    },
  );

  it("shows and submits the term the officer reviewed", () => {
    const html = renderToStaticMarkup(
      createElement(NewProjectDialog, {
        open: true,
        onOpenChange: vi.fn(),
        term: { id: "term-a", label: "First Semester · AY 2026-2027" },
      }),
    );
    expect(html).toContain("First Semester · AY 2026-2027");
    expect(html).toContain('name="expectedTermId" value="term-a"');
  });

  it("rejects missing or unsafe metadata and stale terms without writing", async () => {
    const before = await sandbox.listProjects();
    const { id } = await sandbox.getCurrentTerm();
    const legacy = new FormData();
    legacy.set("name", "Campus Garden");
    legacy.set("status", "Proposed");
    legacy.set("published", "false");
    expect(await createProjectAction(null, legacy)).toMatchObject({
      error: { code: "invalid_input" },
    });
    const invalid: Record<string, string>[] = [
      { expectedTermId: "" },
      { creationKey: "*" },
      { published: "true" },
    ];
    for (const data of invalid) {
      expect(await submit(id, data)).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    }
    expect(await submit("other")).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await sandbox.listProjects()).toEqual(before);
  });

  it("returns the same draft on retry, refuses changed input and allows a separate intent", async () => {
    const { id } = await sandbox.getCurrentTerm();
    const before = await sandbox.listProjects();
    const first = await submit(id);
    expect(first).toMatchObject({ ok: true, data: { published: false } });
    expect(await submit(id)).toEqual(first);
    expect(await submit(id, { name: "Different" })).toMatchObject({ error: { code: "conflict" } });
    expect(await sandbox.listProjects()).toHaveLength(before.length + 1);
    expect(await submit(id, { creationKey: crypto.randomUUID() })).toMatchObject({
      ok: true,
      data: { slug: "campus-garden-2" },
    });
  });

  it("avoids a slug-only redirect if the term changes after the draft was saved", async () => {
    const term = await sandbox.getCurrentTerm();
    const current = vi
      .spyOn(sandbox, "getCurrentTerm")
      .mockResolvedValueOnce({ ...term, id: "next" });
    try {
      expect(await submit(term.id)).toMatchObject({
        ok: false,
        error: { code: "conflict", mutationApplied: true },
      });
      expect(await sandbox.getAdminProject("campus-garden")).toMatchObject({ published: false });
    } finally {
      current.mockRestore();
    }
  });

  it("reconciles a committed insert after response loss, even with a fresh store", async () => {
    const term = {
      id: "term-a",
      name: "First Semester",
      academic_year: "2026-2027",
      starts_on: "2026-08-01",
      ends_on: "2026-12-31",
      is_current: true,
      publication_status: "published",
    };
    const projects: Record<string, unknown>[] = [];
    const audit: Record<string, unknown>[] = [];
    let unavailable = false;
    let writes = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/academic_terms")) return Response.json([term]);
        if (url.pathname.endsWith("/admin_audit_log")) {
          if (unavailable) throw new Error("offline");
          const filter = url.searchParams.get("request_id") ?? "";
          return Response.json(
            audit.filter((row) =>
              String(row.request_id).startsWith(
                filter.replace(/^(like|eq)\./, "").replace(/\*$/, ""),
              ),
            ),
          );
        }
        if (init?.method === "POST") {
          writes++;
          const row = { ...JSON.parse(String(init.body)), created_at: "2026-10-21T10:00:00Z" };
          projects.push(row);
          audit.push({
            request_id: new Headers(init.headers).get("x-request-id"),
            entity_id: row.id,
            after: row,
          });
          throw new Error("lost response");
        }
        return Response.json(projects);
      }),
    );
    vi.mocked(getAdminStore).mockImplementation(
      () => new SupabaseAdminStore("https://test.invalid", "test"),
    );
    expect(await submit("old-term")).toMatchObject({ error: { code: "conflict" } });
    expect(writes).toBe(0);
    const first = await submit(term.id);
    expect(first).toMatchObject({ ok: true, data: { slug: "campus-garden" } });
    expect(await submit(term.id)).toEqual(first);
    expect(await submit(term.id, { summary: "Changed" })).toMatchObject({
      error: { code: "conflict" },
    });
    unavailable = true;
    expect(await submit(term.id)).toMatchObject({ error: { code: "upstream_error" } });
    unavailable = false;
    projects.length = 0;
    expect(await submit(term.id)).toMatchObject({ error: { code: "conflict" } });
    expect(writes).toBe(1);
  });

  it("qualifies event visibility when the reviewed term may have changed", async () => {
    const term = await sandbox.getCurrentTerm();
    expect(
      eventPublishToastCopy(
        true,
        { ...term, publicationStatus: "published", isPublished: true },
        false,
      ),
    ).toContain("only if the term is still published");
  });
});
