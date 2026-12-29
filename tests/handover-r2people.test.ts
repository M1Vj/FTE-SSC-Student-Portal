import { act, createElement as h, type ComponentProps } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOfficerAction, updateOfficerAction } from "@/server/admin/actions/officers";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { OfficerEditorForm } from "@/components/admin/officers/officer-editor-form";
import * as identity from "@/components/admin/ui/admin-identity";
import { OfficerDirectory } from "@/components/public/officer-directory";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "@/domain/public-board-fixture";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  store: vi.fn(),
  revalidate: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: mocks.store }));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: mocks.revalidate }));
vi.mock("@/components/public/officers/officers.engine", () => {
  throw new Error("Chunk unavailable");
});
vi.mock("@/components/admin/ui", () => ({
  Button: "button",
  useToast: () => mocks.toast,
  TextField: ({ id, name, value, onChange }: ComponentProps<"input">) =>
    h("input", { id, name, value, onChange }),
  SelectField: ({ children, value, onChange }: ComponentProps<"select">) =>
    h("select", { value, onChange }, children),
  ErrorSummary: ({ title }: { title: string }) => h("div", { role: "alert" }, title),
}));

const ctx = { actor: "tester", requestId: "officer-test" };
const stamp = "2026-12-23T15:45:10.123456+00:00";
const draft = { name: "New Officer", position: "Chair", committee: "", email: "", officeHours: "" };
function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.guard.mockResolvedValue({ ok: true, mode: "live", data: ctx });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function live(respond: (url: URL, init: RequestInit) => Response) {
  const request = vi.fn(async (resource: string, init: RequestInit) => {
    const url = new URL(resource);
    if (url.pathname.endsWith("/academic_terms"))
      return Response.json([
        {
          id: "term",
          starts_on: "2000-01-01",
          ends_on: "2100-12-31",
          is_current: true,
          publication_status: "published",
        },
      ]);
    return respond(url, init);
  });
  vi.stubGlobal("fetch", request);
  const store = new SupabaseAdminStore("https://example.invalid", "test");
  mocks.store.mockReturnValue(store);
  return { store, request };
}

it("rejects missing or malformed edit stamps before dispatch, including direct full replacements", async () => {
  const { store, request } = live(() => Response.json([]));
  for (const version of [undefined, "", "bogus", "2026-02-31T00:00:00Z"]) {
    const data = form({ id: "A", ...draft });
    if (version !== undefined) data.set("expectedUpdatedAt", version);
    expect(await updateOfficerAction(null, data)).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
  }
  expect(await store.updateOfficer("A", draft, ctx)).toMatchObject({
    ok: false,
    error: { code: "invalid_input" },
  });
  expect(request).not.toHaveBeenCalled();
});

it("compares the exact rendered timestamp in a single term-scoped PATCH and rejects stale rows", async () => {
  const writes: URL[] = [];
  live((url, init) => {
    if (init.method !== "PATCH") return Response.json([]);
    writes.push(url);
    return Response.json(
      writes.length === 1
        ? [
            {
              ...draft,
              id: "A",
              active: true,
              office_hours: "",
              updated_at: "2026-12-24T00:00:00Z",
            },
          ]
        : [],
    );
  });
  const data = form({ id: "A", ...draft, expectedUpdatedAt: stamp });
  expect(await updateOfficerAction(null, data)).toMatchObject({ ok: true });
  expect(await updateOfficerAction(null, data)).toMatchObject({
    ok: false,
    error: { code: "conflict" },
  });
  expect(writes).toHaveLength(2);
  for (const url of writes) {
    expect(url.searchParams.getAll("updated_at")).toEqual(["eq." + stamp]);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      id: "eq.A",
      term_id: "eq.term",
      updated_at: "eq." + stamp,
    });
  }
  expect(mocks.revalidate).toHaveBeenCalledTimes(1);
});

it("admits only one concurrent sandbox edit from the same baseline", async () => {
  const store = new SandboxAdminStore();
  mocks.store.mockReturnValue(store);
  const [row] = await store.listOfficers();
  const results = await Promise.all(
    ["First", "Second"].map((name) =>
      updateOfficerAction(
        null,
        form({ ...draft, name, id: row!.id, expectedUpdatedAt: row!.updatedAt! }),
      ),
    ),
  );
  expect(results).toMatchObject([{ ok: true }, { ok: false, error: { code: "conflict" } }]);
  expect((await store.listOfficers()).find(({ id }) => id === row!.id)?.name).toBe("First");
});

it("uses one officer ID for a replay after the insert response was lost", async () => {
  const ids: string[] = [];
  live((_url, init) => {
    if (init.method === "GET") return Response.json([]);
    ids.push(JSON.parse(String(init.body)).id);
    if (ids.length === 1) throw new Error("Response lost");
    return Response.json({ code: "23505" }, { status: 409 });
  });
  const data = form({ ...draft, createKey: crypto.randomUUID() });
  const dropped = await createOfficerAction(null, data);
  expect(dropped).toMatchObject({
    ok: false,
    error: { code: "upstream_error" },
  });
  if (!dropped.ok) expect(dropped.error.mutationApplied).toBeUndefined();
  expect(mocks.revalidate).toHaveBeenCalledTimes(1);
  expect(await createOfficerAction(null, data)).toMatchObject({
    ok: false,
    error: { code: "conflict" },
  });
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
});

it("rejects untrusted create IDs before reaching the database", async () => {
  const { request } = live(() => Response.json([]));
  for (const createKey of ["", "OFF-existing", crypto.randomUUID() + "?select=*"]) {
    expect(await createOfficerAction(null, form({ ...draft, createKey }))).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
  }
  expect(request).not.toHaveBeenCalled();
});

it("does not report success for an unreadable write response", async () => {
  live(() => Response.json(null));
  expect(
    await updateOfficerAction(null, form({ id: "A", ...draft, expectedUpdatedAt: stamp })),
  ).toMatchObject({
    ok: false,
    error: { code: "upstream_error", mutationApplied: true },
  });
  expect(mocks.revalidate).toHaveBeenCalledTimes(1);
});

const jsdom = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdom)("mounted officer recovery", () => {
  let root: Root;
  let win: Window & typeof globalThis;
  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdom!);
    win = new JSDOM('<div id="app"></div>', { url: "https://example.invalid/" }).window;
    for (const key of [
      "window",
      "document",
      "HTMLElement",
      "Element",
      "FormData",
      "Event",
    ] as const)
      vi.stubGlobal(key, win[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => {
      f();
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.getElementById("app")!);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
    win.close();
  });

  it.each(["original", "current"])(
    "keeps the officer key with its %s term until explicit reset",
    async (term) => {
      vi.spyOn(identity, "opaqueAccountKey").mockResolvedValue("test-owner");
      const slot = "admin:officer-create:v2:test-owner";
      const marker = { termId: "original", key: crypto.randomUUID() };
      win.sessionStorage.setItem(slot, JSON.stringify(marker));
      const createOfficer = vi
        .fn()
        .mockResolvedValue({ ok: false, error: { code: "invalid_input", message: "Check name" } });
      mocks.store.mockReturnValue({ mode: "live", createOfficer });
      await act(async () =>
        root.render(
          h(OfficerEditorForm, {
            officer: null,
            committees: [],
            positions: [],
            expectedTermId: term,
            onClose: vi.fn(),
            onDirtyChange: vi.fn(),
            onPendingChange: vi.fn(),
          }),
        ),
      );
      const editor = document.querySelector("form")!;
      for (const name of ["name", "position"] as const) {
        const input = editor.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
            input,
            draft[name],
          );
          input.dispatchEvent(new win.Event("input", { bubbles: true }));
        });
      }
      expect(new FormData(editor).get("expectedTermId")).toBe("original");
      if (term === "current") {
        await act(async () => editor.requestSubmit());
        expect(createOfficer).not.toHaveBeenCalled();
        expect(win.sessionStorage.getItem(slot)).toBe(JSON.stringify(marker));
        const reset = editor.querySelector<HTMLButtonElement>('[role="status"] button')!;
        expect(reset.textContent).toContain("Start a new officer in the current term");
        await act(async () => reset.click());
        expect(win.sessionStorage.getItem(slot)).toBeNull();
      }
      expect(new FormData(editor).get("expectedTermId")).toBe(term);
      await act(async () => editor.requestSubmit());
      expect(createOfficer).toHaveBeenCalledTimes(1);
      const sent = createOfficer.mock.calls[0]![1];
      expect(sent.expectedTermId).toBe(term);
      if (term === "current") expect(sent.officerCreateKey).not.toBe(marker.key);
      else expect(sent.officerCreateKey).toBe(marker.key);
      expect(JSON.parse(win.sessionStorage.getItem(slot)!)).toEqual({
        termId: term,
        key: sent.officerCreateKey,
      });
    },
  );

  it.each(["same-term", "term-rollover"] as const)(
    "clears a conflict review gate and rotates the key on explicit reset (%s)",
    async (scenario) => {
      vi.spyOn(identity, "opaqueAccountKey").mockResolvedValue("test-owner");
      const slot = "admin:officer-create:v2:test-owner";
      const marker = { termId: "original", key: crypto.randomUUID() };
      win.sessionStorage.setItem(slot, JSON.stringify(marker));
      const createOfficer = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          error: { code: "conflict", message: "Another officer already used this request." },
        })
        .mockResolvedValueOnce({
          ok: true,
          mode: "live",
          data: { id: "OFF-NEW", ...draft, active: true },
        });
      mocks.store.mockReturnValue({ mode: "live", createOfficer });
      const reviewChanges: boolean[] = [];
      const onClose = vi.fn();
      const renderFor = (expectedTermId: string) =>
        act(async () =>
          root.render(
            h(OfficerEditorForm, {
              officer: null,
              committees: [],
              positions: [],
              expectedTermId,
              onClose,
              onDirtyChange: vi.fn(),
              onPendingChange: vi.fn(),
              onReviewChange: (required) => reviewChanges.push(required),
            }),
          ),
        );

      await renderFor("original");
      const editor = document.querySelector("form")!;
      for (const name of ["name", "position"] as const) {
        const input = editor.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
            input,
            draft[name],
          );
          input.dispatchEvent(new win.Event("input", { bubbles: true }));
        });
      }

      await act(async () => editor.requestSubmit());
      expect(createOfficer).toHaveBeenCalledTimes(1);
      expect(reviewChanges.at(-1)).toBe(true);
      expect(editor.textContent).toContain("Another officer already used this request.");

      const targetTerm = scenario === "term-rollover" ? "current" : "original";
      if (scenario === "term-rollover") {
        await renderFor("current");
        expect(reviewChanges.at(-1)).toBe(true);
      }

      const reset = editor.querySelector<HTMLButtonElement>('[role="status"] button')!;
      expect(reset.textContent).toContain(
        scenario === "term-rollover"
          ? "Start a new officer in the current term"
          : "Start a new officer",
      );
      await act(async () => reset.click());
      expect(win.sessionStorage.getItem(slot)).toBeNull();
      expect(reviewChanges.at(-1)).toBe(false);
      expect(document.activeElement?.id).toBe("officer-name");
      expect(editor.textContent).not.toContain("Another officer already used this request.");
      expect(new FormData(editor).get("expectedTermId")).toBe(targetTerm);

      await act(async () => editor.requestSubmit());
      expect(createOfficer).toHaveBeenCalledTimes(2);
      const second = createOfficer.mock.calls[1]![1];
      expect(second.expectedTermId).toBe(targetTerm);
      expect(second.officerCreateKey).not.toBe(marker.key);
      expect(onClose).toHaveBeenCalledTimes(1);
    },
  );

  it("pins the original term after an unconfirmed 503 if the active term rolls over while mounted", async () => {
    vi.spyOn(identity, "opaqueAccountKey").mockResolvedValue("test-owner");
    const slot = "admin:officer-create:v2:test-owner";
    const createOfficer = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "upstream_error", message: "The new officer could not be confirmed." },
      })
      .mockResolvedValueOnce({
        ok: true,
        mode: "live",
        data: { id: "OFF-ROLLOVER", ...draft, active: true },
      });
    mocks.store.mockReturnValue({ mode: "live", createOfficer });
    const onClose = vi.fn();
    const renderFor = (expectedTermId: string) =>
      act(async () =>
        root.render(
          h(OfficerEditorForm, {
            officer: null,
            committees: [],
            positions: [],
            expectedTermId,
            onClose,
            onDirtyChange: vi.fn(),
            onPendingChange: vi.fn(),
          }),
        ),
      );

    await renderFor("original");
    const editor = document.querySelector("form")!;
    for (const name of ["name", "position"] as const) {
      const input = editor.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
          input,
          draft[name],
        );
        input.dispatchEvent(new win.Event("input", { bubbles: true }));
      });
    }

    await act(async () => editor.requestSubmit());
    expect(createOfficer).toHaveBeenCalledTimes(1);
    const firstKey = createOfficer.mock.calls[0]![1].officerCreateKey;
    expect(JSON.parse(win.sessionStorage.getItem(slot)!)).toEqual({
      termId: "original",
      key: firstKey,
    });

    // Active term rolls over while the form stays open: retry into the new term must stay blocked.
    await renderFor("current");
    expect(new FormData(editor).get("expectedTermId")).toBe("original");
    await act(async () => editor.requestSubmit());
    expect(createOfficer).toHaveBeenCalledTimes(1);

    const reset = editor.querySelector<HTMLButtonElement>('[role="status"] button')!;
    expect(reset.textContent).toContain("Start a new officer in the current term");
    await act(async () => reset.click());
    expect(win.sessionStorage.getItem(slot)).toBeNull();
    expect(document.activeElement?.id).toBe("officer-name");
    expect(new FormData(editor).get("expectedTermId")).toBe("current");

    await act(async () => editor.requestSubmit());
    expect(createOfficer).toHaveBeenCalledTimes(2);
    const second = createOfficer.mock.calls[1]![1];
    expect(second.expectedTermId).toBe("current");
    expect(second.officerCreateKey).not.toBe(firstKey);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("retains the typed draft and blocks Enter resubmission after a lost create response", async () => {
    const createOfficer = vi.fn().mockRejectedValue(new Error("Dropped response"));
    mocks.store.mockReturnValue({ mode: "live", createOfficer });
    const close = vi.fn();
    await act(async () =>
      root.render(
        h(OfficerEditorForm, {
          officer: null,
          committees: [],
          positions: [],
          onClose: close,
          onDirtyChange: vi.fn(),
          onPendingChange: vi.fn(),
        }),
      ),
    );
    for (const [key, value] of Object.entries(draft)) {
      if (!value) continue;
      const input = document.querySelector<HTMLInputElement>(`input[name="${key}"]`)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new win.Event("input", { bubbles: true }));
      });
    }
    const editor = document.querySelector("form")!;
    await act(async () => editor.requestSubmit());
    expect(document.querySelector<HTMLInputElement>("#officer-name")!.value).toBe(draft.name);
    expect(document.querySelector('a[target="_blank"]')?.getAttribute("href")).toContain(
      "/admin/officers",
    );
    expect(document.activeElement?.id).toBe("officer-form-summary");
    await act(async () => editor.requestSubmit());
    expect(createOfficer).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    await act(async () => editor.querySelector("button")!.click());
    await act(async () => editor.requestSubmit());
    expect(createOfficer).toHaveBeenCalledTimes(2);
    expect(createOfficer.mock.calls[0]![1].officerCreateKey).toBeTruthy();
    expect(createOfficer.mock.calls[0]![1].officerCreateKey).toBe(
      createOfficer.mock.calls[1]![1].officerCreateKey,
    );
    await act(async () => editor.requestSubmit());
    expect(createOfficer).toHaveBeenCalledTimes(2);
  });

  it("keeps the draft paired with its original stamp after refreshed props and a stale save", async () => {
    const store = new SandboxAdminStore();
    const [snapshot] = await store.listOfficers();
    const updateOfficer = vi
      .fn()
      .mockResolvedValue({ ok: false, error: { code: "conflict", message: "Officer changed." } });
    mocks.store.mockReturnValue({ mode: "live", updateOfficer });
    const close = vi.fn();
    const render = (updatedAt: string) =>
      act(async () =>
        root.render(
          h(OfficerEditorForm, {
            officer: { ...snapshot!, updatedAt },
            committees: [snapshot!.committee],
            positions: [],
            onClose: close,
            onDirtyChange: vi.fn(),
            onPendingChange: vi.fn(),
          }),
        ),
      );
    await render(stamp);
    const input = document.querySelector<HTMLInputElement>("#officer-name")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
        input,
        draft.name,
      );
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
    });
    await render("2026-12-24T00:00:00Z");
    const editor = document.querySelector("form")!;
    await act(async () => editor.requestSubmit());
    expect(updateOfficer).toHaveBeenCalledWith(
      snapshot!.id,
      expect.objectContaining({ name: draft.name }),
      {
        ...ctx,
        expectedUpdatedAt: stamp,
      },
    );
    expect(input.value).toBe(draft.name);
    expect(document.activeElement?.id).toBe("officer-form-summary");
    expect(editor.textContent).toContain("Officer changed.");
    await act(async () => editor.requestSubmit());
    expect(updateOfficer).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  it("shows keyboard-accessible contact details when the interactive chunk fails", async () => {
    await act(async () =>
      root.render(
        h(OfficerDirectory, {
          publication: CURRENT_PUBLICATION,
          term: { ...PUBLIC_TERMS[0], isCurrent: true },
        }),
      ),
    );
    await vi.waitFor(() =>
      expect(document.querySelector('[aria-label="Officer contact details"] summary')).toBeTruthy(),
    );
    expect(document.querySelector("#officersRail")).toBeNull();
    expect(
      document.querySelectorAll('[aria-label="Officer contact details"] li').length,
    ).toBeGreaterThanOrEqual(CURRENT_PUBLICATION.appointments.length);
    await act(async () =>
      document.querySelector<HTMLButtonElement>("[data-officer-retry]")!.click(),
    );
    expect(document.activeElement?.hasAttribute("data-officer-retry")).toBe(true);
    expect(document.querySelector('[aria-label="Officer contact details"] summary')).toBeTruthy();
  });
});
