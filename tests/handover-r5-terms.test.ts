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
  updatedAt: "2026-05-02T00:00:00.000002Z",
  isPublished: false,
  isCurrent: false,
  openingCents: 0,
};
const initial = { ...DEFAULT_SITE_SETTINGS, version: term.updatedAt, heroHeadline: "Original" };
let root: Root;
let dom: { window: Window & typeof globalThis };
function findButton(label: string) {
  const scope = document.querySelector("dialog[open]") ?? document;
  const item = [...scope.querySelectorAll("button")].find(
    (b) => b.textContent?.replace(/^\+/, "").trim() === label && !b.closest("[hidden]"),
  );
  return item;
}
function button(label: string) {
  const item = findButton(label);
  if (!item) throw new Error("Missing button " + label);
  return item;
}
async function click(label: string) {
  await act(async () => {
    const target = button(label);
    target.focus();
    target.click();
  });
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
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  const { createRoot } = await import("react-dom/client");
  root = createRoot(document.querySelector("main")!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  dom.window.close();
  vi.unstubAllGlobals();
});
const other: AdminTerm = {
  ...term,
  id: "another-term",
  academicYear: "2028-2029",
  startsOn: "2028-08-01",
  endsOn: "2028-12-01",
  label: "Remaining term",
};
const collision = { ...term, id: "different-id", label: "Existing term" };
const newer = "2026-05-02T00:00:00.000003Z";
const older = "2026-05-02T00:00:00.000001Z";
const dialog = () => document.querySelector<HTMLDialogElement>("dialog[open]")!;
const picker = () =>
  document.querySelector<HTMLButtonElement>(
    'button[aria-haspopup="listbox"].admin-term-picker-trigger',
  )!;

async function lostEdit() {
  mocks.term.mockRejectedValueOnce(new Error("lost"));
  await click("Edit");
  const input = await edit("term-management-label", "Unsaved term label");
  await click("Save changes");
  expect((mocks.term.mock.calls[0]![1] as FormData).get("expectedUpdatedAt")).toBe(term.updatedAt);
  expect(input.readOnly).toBe(true);
  return input;
}

async function lostCreate() {
  mocks.term.mockResolvedValueOnce({ ok: false, error: { code: "conflict", message: "Conflict" } });
  await click("Add term");
  const input = await edit("term-management-label", "Unsaved term label");
  await edit("term-management-academicYear", term.academicYear);
  await edit("term-management-startsOn", term.startsOn);
  await edit("term-management-endsOn", term.endsOn);
  await click("Add term");
  return input;
}

async function settings(tab: "homepage" | "terms") {
  const { SettingsClient } = await import("@/components/admin/settings/settings-client");
  const { UnsavedChangesProvider } = await import("@/components/admin/ui/guarded-link");
  window.history.replaceState({}, "", "/admin/settings?tab=" + tab);
  const page = createElement(SettingsClient, {
    initial,
    initialTab: tab,
    recentChanges: [],
    auditUnavailable: false,
    terms: [term, other],
    termsUnavailable: false,
    allowCorrections: true,
    capabilities: { canManageAccounts: false, canManageEmail: false, canManageTerms: true },
  });
  await act(async () => root.render(createElement(UnsavedChangesProvider, null, page)));
}

it("allows local dismissal after Trash without submitting or erasing a different Settings draft", async () => {
  await settings("homepage");
  await edit("settings-heroHeadline", "Keep this site draft");
  await click("Terms");
  await settings("terms");
  const input = await lostEdit();
  mocks.list.mockResolvedValue([other]);
  await click("Reload term list");
  expect(dialog().textContent).toContain("Trash");
  expect(findButton("Use saved term")).toBeUndefined();
  expect(findButton("Continue editing")).toBeUndefined();
  await click("Review later");
  expect(document.activeElement).toBe(button("Review term save"));
  await click("Review term save");
  await click("Reload term list");
  expect(mocks.access).toHaveBeenCalledTimes(2);
  expect(mocks.list).toHaveBeenCalledTimes(2);
  await click("Discard local draft");
  expect(dialog().textContent).toContain("Discard this local term draft?");
  expect(document.activeElement).toBe(button("Keep reviewing"));
  expect(input.value).toBe("Unsaved term label");
  await act(async () => input.form!.requestSubmit());
  await click("Keep reviewing");
  expect(document.activeElement).toBe(button("Discard local draft"));
  await click("Discard local draft");
  await act(async () => {
    dialog().dispatchEvent(new window.Event("cancel", { cancelable: true }));
  });
  expect(document.activeElement).toBe(button("Discard local draft"));
  await click("Discard local draft");
  await click("Discard draft and close");
  expect(dialog()).toBeNull();
  expect(picker()).toBeTruthy();
  expect(document.activeElement).toBe(picker());
  expect(document.querySelector("[data-term-id]")?.getAttribute("data-term-id")).toBe(other.id);
  await act(async () => {
    picker().dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
  });
  expect(document.activeElement?.getAttribute("role")).toBe("listbox");
  expect(document.querySelectorAll('[role="option"][data-term-option]')).toHaveLength(1);
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(document.activeElement).toBe(picker());
  await settings("homepage");
  expect(document.querySelector<HTMLInputElement>("#settings-heroHeadline")?.value).toBe(
    "Keep this site draft",
  );
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.term).toHaveBeenCalledOnce();
  expect(mocks.toast).not.toHaveBeenCalled();
});

it("identifies a different ID occupying the same semester without adopting it", async () => {
  await renderTerms([other]);
  const input = await lostCreate();
  mocks.list.mockResolvedValue([other, collision]);
  await click("Reload term list");
  expect(dialog().textContent).toContain("different term");
  expect(dialog().textContent).toContain("could not confirm");
  expect(input.value).toBe("Unsaved term label");
  expect(input.readOnly).toBe(true);
  expect(findButton("Continue editing")).toBeUndefined();
  expect(findButton("Use saved term")).toBeUndefined();
  await click("Discard local draft");
  await click("Discard draft and close");
  expect(document.activeElement).toBe(picker());
  expect(document.querySelector("[data-term-id]")?.getAttribute("data-term-id")).toBe(other.id);
  await click("Add term");
  expect(document.querySelector<HTMLInputElement>("#term-management-label")?.value).toBe("");
  expect(mocks.term).toHaveBeenCalledOnce();
  expect(mocks.toast).not.toHaveBeenCalled();
});

it("focuses Add term after the last term disappears and releases the unsaved guard", async () => {
  await renderTerms();
  await lostEdit();
  mocks.list.mockResolvedValue([]);
  await click("Reload term list");
  const blocked = () =>
    !window.dispatchEvent(new window.Event("beforeunload", { cancelable: true }));
  expect(blocked()).toBe(true);
  await click("Discard local draft");
  await click("Discard draft and close");
  expect(blocked()).toBe(false);
  expect(picker()).toBeNull();
  expect(document.activeElement).toBe(button("Add term"));
  expect(mocks.term).toHaveBeenCalledOnce();
});

it("keeps failed, malformed, inconsistent and stale reads locked and coalesces a repeat read", async () => {
  await renderTerms();
  const input = await lostEdit();
  mocks.access.mockRejectedValueOnce(new Error("denied"));
  await click("Reload term list");
  expect(mocks.list).not.toHaveBeenCalled();
  mocks.list.mockRejectedValueOnce(new Error("offline"));
  const invalid = [
    [{ ...term, updatedAt: older }],
    [{ ...term, label: "conflicting" }],
    [term, term],
    [{ ...other, updatedAt: undefined }],
  ];
  for (const rows of invalid) mocks.list.mockResolvedValueOnce(rows);
  for (let i = 0; i <= invalid.length; i++) {
    await click("Reload term list");
    expect(findButton("Discard local draft")).toBeUndefined();
    expect(findButton("Continue editing")).toBeUndefined();
    expect(button("Save changes").disabled).toBe(true);
    expect(dialog().textContent).toContain("Could not read");
  }
  let finish!: (rows: AdminTerm[]) => void;
  mocks.list.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await act(async () => {
    const reload = button("Reload term list");
    reload.click();
    reload.click();
  });
  expect(button("Reload term list").disabled).toBe(true);
  expect(mocks.list).toHaveBeenCalledTimes(invalid.length + 2);
  await renderTerms([{ ...term, updatedAt: newer }]);
  await renderTerms([term]);
  await act(async () => finish([]));
  expect(findButton("Discard local draft")).toBeUndefined();
  mocks.list.mockResolvedValueOnce([{ ...term, updatedAt: newer, label: "New version" }]);
  await click("Reload term list");
  expect(findButton("Discard local draft")).toBeUndefined();
  expect(input.value).toBe("Unsaved term label");
  await click("Use saved term");
  expect(document.querySelector("[data-term-id]")?.textContent).toContain("New version");
  expect(mocks.term).toHaveBeenCalledOnce();
});

it("rejects a stale collision and allows a repeated guarded check to find the original ID", async () => {
  await renderTerms([collision]);
  await lostCreate();
  mocks.list
    .mockResolvedValueOnce([{ ...collision, updatedAt: older }])
    .mockResolvedValueOnce([collision])
    .mockResolvedValueOnce([term]);
  await click("Reload term list");
  expect(findButton("Discard local draft")).toBeUndefined();
  await click("Reload term list");
  expect(button("Discard local draft")).toBeDefined();
  await click("Reload term list");
  expect(findButton("Discard local draft")).toBeUndefined();
  expect(button("Use saved term")).toBeDefined();
  expect(mocks.term).toHaveBeenCalledOnce();
});

it("distinguishes an actual version conflict from a lost response and cancels stale confirmation", async () => {
  await renderTerms();
  mocks.term.mockResolvedValueOnce({
    ok: false,
    error: { code: "conflict", message: "This term changed. Reload and review before saving." },
  });
  await click("Edit");
  const input = await edit("term-management-label");
  await click("Save changes");
  expect(dialog().textContent).toContain("This term changed. Reload and review before saving.");
  mocks.list.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...term, updatedAt: newer }]);
  await click("Reload term list");
  await click("Discard local draft");
  await renderTerms([{ ...term, updatedAt: newer }]);
  expect(findButton("Discard draft and close")).toBeUndefined();
  expect(findButton("Discard local draft")).toBeUndefined();
  expect(input.value).toBe("My edit");
  await click("Reload term list");
  expect(button("Use saved term")).toBeDefined();
  expect(mocks.term).toHaveBeenCalledOnce();
});

it("keeps a correction and its reason available for copying while reviewing a missing term", async () => {
  const published: AdminTerm = { ...term, isPublished: true, publicationStatus: "published" };
  await renderTerms([published]);
  mocks.term.mockRejectedValueOnce(new Error("lost"));
  mocks.list.mockResolvedValueOnce([]).mockResolvedValueOnce([published]);
  await click("Correct");
  await edit("term-management-label", "My correction");
  await click("Review correction");
  const reason = await edit("term-management-reason", "Correct the displayed name");
  await click("Save correction");
  expect(dialog().textContent).not.toContain("This term changed.");
  await click("Reload term list");
  await click("Discard local draft");
  expect(dialog().querySelector("ins")?.textContent).toBe("My correction");
  expect(reason.value).toBe("Correct the displayed name");
  expect(reason.readOnly).toBe(true);
  await click("Keep reviewing");
  await click("Reload term list");
  await click("Continue editing");
  expect(document.activeElement).toBe(reason);
  expect(reason.readOnly).toBe(false);
  expect(mocks.term).toHaveBeenCalledOnce();
});

it("does not revive a stale collision after a newer version arrived during a read", async () => {
  await renderTerms([collision]);
  await lostCreate();
  let finish!: (rows: AdminTerm[]) => void;
  mocks.list.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await click("Reload term list");
  await renderTerms([{ ...collision, updatedAt: newer }]);
  await renderTerms([collision]);
  await act(async () => finish([collision]));
  expect(findButton("Discard local draft")).toBeUndefined();
  expect(dialog().textContent).toContain("Could not read");
  mocks.list.mockResolvedValueOnce([{ ...collision, updatedAt: newer }]);
  await click("Reload term list");
  expect(button("Discard local draft")).toBeDefined();
  expect(mocks.term).toHaveBeenCalledOnce();
});

it("keeps the guarded picker across an unchanged page render and accepts a later restored version", async () => {
  await renderTerms([term, other]);
  await lostEdit();
  mocks.list.mockResolvedValueOnce([other]);
  await click("Reload term list");
  await click("Discard local draft");
  await click("Discard draft and close");
  await renderTerms([{ ...term }, { ...other }]);
  expect(picker().textContent).toContain("2028–2029");
  await renderTerms([{ ...term, updatedAt: newer }, other]);
  await act(async () => picker().click());
  expect(document.querySelectorAll('[role="option"][data-term-option]')).toHaveLength(2);
  await act(async () => picker().click());
  await click("Edit");
  expect(document.querySelector<HTMLInputElement>("#term-management-label")?.value).toBe(
    other.label,
  );
  expect(mocks.term).toHaveBeenCalledOnce();
});

it("preserves a collision from a different ID even when the former occupant has a later timestamp", async () => {
  await renderTerms([{ ...term, updatedAt: newer }]);
  await lostCreate();
  mocks.list.mockResolvedValueOnce([collision]);
  await click("Reload term list");
  expect(button("Discard local draft")).toBeDefined();
  expect(findButton("Use saved term")).toBeUndefined();
  expect(mocks.term).toHaveBeenCalledOnce();
});
