import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AdminTerm } from "@/domain/terms";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";

const mocks = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  term: vi.fn(),
  save: vi.fn(),
  read: vi.fn(),
  access: vi.fn(),
  list: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, unstable_rethrow: vi.fn() }));
vi.mock("../app/(admin)/admin/settings/actions", () => ({
  saveSiteSettingsAction: mocks.save,
  readSiteSettingsForReviewAction: mocks.read,
}));
vi.mock("@/server/admin/actions/terms", () => ({ manageTermAction: mocks.term }));
vi.mock("@/server/admin/permissions", () => ({ requireSuperAdmin: mocks.access }));
vi.mock("@/server/admin/reader", () => ({
  adminReader: { for: () => ({ listTerms: mocks.list }) },
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: () => undefined,
  useUnsavedChangesGuard: () => undefined,
  useToast: () => mocks.toast,
  useAnnounce: () => vi.fn(),
}));

const term: AdminTerm = {
  id: "TERM-2027-2028-FIRST",
  label: "Original",
  academicYear: "2027-2028",
  semester: "First Semester",
  startsOn: "2027-08-01",
  endsOn: "2027-12-01",
  publicationStatus: "draft",
  updatedAt: "2026-05-02T00:00:00Z",
  isPublished: false,
  isCurrent: false,
  openingCents: 0,
};
const initial = { ...DEFAULT_SITE_SETTINGS, version: term.updatedAt, heroHeadline: "Original" };
let root: Root;
let dom: { window: Window & typeof globalThis };
function button(label: string) {
  const scope = document.querySelector("dialog[open]") ?? document;
  const item = [...scope.querySelectorAll("button")].find(
    (b) => b.textContent?.replace(/^\+/, "").trim() === label && !b.closest("[hidden]"),
  );
  if (!item) throw new Error("Missing button " + label);
  return item;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
async function edit(id: string, value = "My edit") {
  const input = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  return input;
}

async function renderTerms(terms: AdminTerm[] = [term], unavailable = false) {
  const { TermsSection } = await import("@/components/admin/settings/terms-section");
  await act(async () =>
    root.render(
      createElement(TermsSection, {
        initial: terms,
        unavailable,
        audit: [],
        action: mocks.term,
        allowCorrections: true,
      }),
    ),
  );
}
beforeEach(async () => {
  vi.resetAllMocks();
  const { JSDOM } = await import(/* @vite-ignore */ process.env.FTE_JSDOM_MODULE!);
  dom = new JSDOM("<div class='admin-shell'><main></main></div>", {
    url: "https://example.invalid/admin/settings",
    pretendToBeVisual: true,
  });
  for (const key of [
    "window",
    "document",
    "FormData",
    "HTMLElement",
    "HTMLInputElement",
    "Node",
    "Element",
    "navigator",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "getComputedStyle",
  ] as const)
    vi.stubGlobal(key, dom.window[key]);
  vi.stubGlobal("self", window);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.matchMedia = vi.fn(() => ({ matches: true }) as MediaQueryList);
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const { createRoot } = await import("react-dom/client");
  root = createRoot(document.querySelector("main")!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  dom.window.close();
  vi.unstubAllGlobals();
});
it("holds a lost term reply across failed reload and direct resubmission", async () => {
  mocks.term.mockRejectedValue(new Error("lost"));
  mocks.list.mockRejectedValue(new Error("unavailable"));
  await renderTerms();
  await click("Edit");
  const input = await edit("term-management-label");
  await click("Save changes");
  expect(mocks.term).toHaveBeenCalledOnce();
  expect.soft(button("Save changes").disabled).toBe(true);
  await click("Reload term list");
  expect.soft(mocks.list).toHaveBeenCalledOnce();
  expect.soft(input.value).toBe("My edit");
  await act(async () => input.form!.requestSubmit());
  expect.soft(mocks.term).toHaveBeenCalledOnce();
  expect(document.querySelector("dialog")?.textContent).toContain("Could not read");
});

const newer = "2026-05-03T00:00:00Z";
const newest = "2026-05-04T00:00:00Z";
const conflict = {
  ok: false,
  error: { code: "conflict", message: "This item changed. Reload and review before saving." },
};

async function settings(data = initial) {
  const { SettingsClient } = await import("@/components/admin/settings/settings-client");
  await act(async () =>
    root.render(
      createElement(SettingsClient, {
        initial: data,
        initialTab: "homepage",
        recentChanges: [],
        auditUnavailable: false,
        terms: [],
        termsUnavailable: false,
        allowCorrections: false,
        capabilities: { canManageAccounts: false, canManageEmail: false, canManageTerms: false },
      }),
    ),
  );
}

it("merges disjoint changes after stale Settings CAS review and saves only on request", async () => {
  mocks.save.mockResolvedValueOnce(conflict);
  await settings();
  const field = await edit("settings-heroHeadline");
  await click("Save changes");
  expect(button("Save changes").disabled).toBe(true);
  await act(async () => field.form!.requestSubmit());
  expect(mocks.save).toHaveBeenCalledOnce();
  mocks.read
    .mockRejectedValueOnce(new Error("unavailable"))
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce({ ...initial, version: newer, tagline: "Their edit" });
  await click("Reload");
  expect(field.value).toBe("My edit");
  await click("Reload");
  expect(button("Save changes").disabled).toBe(true);
  await click("Reload");
  expect(document.getElementById("settings-save-errors")?.textContent).toContain("Their edit");
  expect(field.value).toBe("My edit");
  await click("Keep my edits");
  expect(mocks.save).toHaveBeenCalledOnce();
  mocks.save.mockResolvedValueOnce({
    ok: true,
    data: { ...initial, heroHeadline: "My edit", tagline: "Their edit", version: newest },
    mode: "sandbox",
  });
  await click("Save changes");
  const form = mocks.save.mock.calls[1][1] as FormData;
  expect(Object.fromEntries(form)).toMatchObject({
    version: newer,
    heroHeadline: "My edit",
    tagline: "Their edit",
  });
  expect(document.querySelector(".admin-settings-savebar")).toBeNull();
});

it("keeps a same-field conflict through stale reads until the officer chooses the saved value", async () => {
  mocks.save.mockResolvedValueOnce({
    ok: false,
    error: { code: "invalid_input", message: "Review again", fieldErrors: { version: "Reload" } },
  });
  await settings();
  const field = await edit("settings-heroHeadline");
  await click("Save changes");
  let resolve!: (value: typeof initial) => void;
  mocks.read.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await click("Reload");
  expect(button("Reload").disabled).toBe(true);
  const latest = { ...initial, version: newest, heroHeadline: "Other officer" };
  await settings(latest);
  await settings(initial);
  await act(async () => resolve({ ...initial, version: newer }));
  expect(button("Save changes").disabled).toBe(true);
  mocks.read.mockResolvedValueOnce(latest);
  await click("Reload");
  const summary = document.getElementById("settings-save-errors")!;
  expect(summary.textContent).toContain("Other officer");
  expect(summary.textContent).toContain("My edit");
  expect(summary.textContent).not.toContain("Keep my edits");
  expect(field.value).toBe("My edit");
  await click("Use saved settings");
  expect(field.value).toBe("Other officer");
  expect(mocks.save).toHaveBeenCalledOnce();
});

it("requires super admin access for the term read, then rejects missing, unversioned and older rows", async () => {
  mocks.term.mockResolvedValue({ ok: false, error: { code: "upstream_error", message: "Lost" } });
  mocks.access.mockRejectedValueOnce(new Error("denied"));
  mocks.list
    .mockResolvedValueOnce([{ ...term, id: "unrelated", updatedAt: newer }])
    .mockResolvedValueOnce([{ ...term, updatedAt: undefined }])
    .mockResolvedValueOnce([{ ...term, updatedAt: "2026-05-01T00:00:00Z" }])
    .mockResolvedValueOnce([term]);
  await renderTerms();
  await click("Publish");
  await click("Publish");
  await click("Reload term list");
  expect(mocks.access).toHaveBeenCalledOnce();
  expect(mocks.list).not.toHaveBeenCalled();
  await click("Review later");
  await renderTerms([], true);
  await click("Review term save");
  await renderTerms();
  for (let i = 0; i < 3; i++) {
    await click("Reload term list");
    expect(button("Publish").disabled).toBe(true);
    expect(document.querySelector("dialog")?.textContent).toContain("Could not read");
  }
  await click("Reload term list");
  expect(button("Publish").disabled).toBe(true);
  await act(async () =>
    document.querySelector<HTMLFormElement>("#term-management-form")!.requestSubmit(),
  );
  expect(mocks.term).toHaveBeenCalledOnce();
  await click("Continue editing");
  expect(button("Publish").disabled).toBe(false);
  expect(mocks.term).toHaveBeenCalledOnce();
});

it("rejects an out-of-order term read and accepts matching details only after explicit review", async () => {
  mocks.term.mockResolvedValueOnce({
    ok: false,
    error: { code: "upstream_error", message: "Lost", mutationApplied: true },
  });
  await renderTerms();
  await click("Edit");
  const input = await edit("term-management-label");
  await click("Save changes");
  let resolve!: (value: AdminTerm[]) => void;
  mocks.list.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await click("Reload term list");
  expect(button("Reload term list").disabled).toBe(true);
  const latest = { ...term, updatedAt: newest, label: "My edit" };
  await renderTerms([latest]);
  await renderTerms([term]);
  await act(async () => resolve([{ ...term, updatedAt: newer }]));
  expect(document.querySelector("dialog")?.textContent).toContain("Could not read");
  expect(input.value).toBe("My edit");
  mocks.list.mockResolvedValueOnce([latest]);
  await click("Reload term list");
  expect(document.querySelector("dialog")?.textContent).toContain("match your form");
  expect(button("Save changes").disabled).toBe(true);
  await act(async () => input.form!.requestSubmit());
  await click("Use saved term");
  expect(mocks.term).toHaveBeenCalledOnce();
  expect(mocks.toast).not.toHaveBeenCalled();
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(document.querySelector("[data-term-id]")?.textContent).toContain("My edit");
});

it("does not treat another term changing as confirmation of a create", async () => {
  const other = { ...term, id: "other", academicYear: "2025-2026", updatedAt: newer };
  mocks.term.mockRejectedValueOnce(new Error("lost"));
  mocks.list.mockResolvedValueOnce([other]).mockResolvedValueOnce([{ ...term, updatedAt: newer }]);
  await renderTerms([]);
  await click("Add term");
  const field = await edit("term-management-label", term.label!);
  await edit("term-management-academicYear", term.academicYear);
  await edit("term-management-startsOn", term.startsOn);
  await edit("term-management-endsOn", term.endsOn);
  await click("Add term");
  await renderTerms([other]);
  expect(button("Add term").disabled).toBe(true);
  await click("Reload term list");
  expect(document.querySelector("dialog")?.textContent).toContain("No term with this school year");
  expect(button("Add term").disabled).toBe(true);
  expect(field.value).toBe(term.label);
  await renderTerms([other, { ...term, updatedAt: newer }]);
  await click("Reload term list");
  expect(document.querySelector("dialog")?.textContent).toContain("match your form");
  await click("Use saved term");
  expect(mocks.term).toHaveBeenCalledOnce();
  expect(mocks.toast).not.toHaveBeenCalled();
});

it("coalesces direct same-turn submissions and keeps the normal term success flow", async () => {
  mocks.term.mockResolvedValueOnce({
    ok: true,
    mode: "live",
    data: { ...term, label: "My edit", updatedAt: newer },
  });
  await renderTerms();
  await click("Edit");
  const field = await edit("term-management-label");
  const form = field.form!;
  await act(async () => {
    form.requestSubmit();
    form.requestSubmit();
  });
  expect(mocks.term).toHaveBeenCalledOnce();
  expect(Object.fromEntries(mocks.term.mock.calls[0][1])).toMatchObject({
    id: term.id,
    expectedUpdatedAt: term.updatedAt,
    label: "My edit",
  });
  expect(mocks.toast).toHaveBeenCalledWith("Term saved");
  expect(mocks.router.refresh).toHaveBeenCalledOnce();
  expect(document.querySelector("dialog[open]")).toBeNull();
});

it("keeps the correction reason and reuses the original stamp only after a reviewed unchanged read", async () => {
  const published: AdminTerm = { ...term, isPublished: true, publicationStatus: "published" };
  mocks.term.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce({
    ok: true,
    mode: "sandbox",
    data: { ...published, label: "My edit", updatedAt: newer },
  });
  mocks.list
    .mockResolvedValueOnce([{ ...published, label: "Conflicting data" }])
    .mockResolvedValueOnce([published]);
  await renderTerms([published]);
  await click("Correct");
  await edit("term-management-label");
  await click("Review correction");
  const reason = await edit("term-management-reason", "Synthetic correction reason");
  await click("Save correction");
  expect(reason.readOnly).toBe(true);
  expect(document.activeElement?.textContent).toContain("Could not confirm");
  await click("Reload term list");
  expect(button("Save correction").disabled).toBe(true);
  await click("Reload term list");
  await click("Continue editing");
  expect(reason.value).toBe("Synthetic correction reason");
  expect(reason.readOnly).toBe(false);
  expect(document.activeElement).toBe(reason);
  expect(mocks.term).toHaveBeenCalledOnce();
  await click("Save correction");
  expect(Object.fromEntries(mocks.term.mock.calls[1][1])).toMatchObject({
    expectedUpdatedAt: term.updatedAt,
    id: term.id,
    label: "My edit",
    reason: "Synthetic correction reason",
  });
});
