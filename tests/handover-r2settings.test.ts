import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  review: vi.fn(),
  access: vi.fn(),
  save: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, unstable_rethrow: vi.fn() }));
vi.mock("@/server/admin/actions/terms", () => ({ manageTermAction: vi.fn() }));
vi.mock("@/server/admin/permissions", () => ({ requireAdminSection: mocks.access }));
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({ ok: true, mode: "sandbox", data: {} }),
}));
vi.mock("@/server/admin/reader", () => ({
  adminReader: { getSiteSettings: mocks.read, for: () => ({ getSiteSettings: mocks.review }) },
}));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({ saveSiteSettings: mocks.save }),
}));
vi.mock("@/server/admin/revalidate", () => ({ revalidateAfterAdminChange: vi.fn() }));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: () => undefined,
  useToast: () => vi.fn(),
  useAnnounce: () => vi.fn(),
}));

const preserved = {
  academicYear: "2028-2029",
  currentTerm: "Second semester",
  primaryCta: "Custom primary",
  secondaryCta: "Custom secondary",
  featuredInitiative: "Custom initiative",
  featuredEvent: "Custom event",
  announcementCount: 4,
};
const initial = { ...DEFAULT_SITE_SETTINGS, ...preserved, version: "v1", heroHeadline: "Original" };
const jsdomModule = process.env.FTE_JSDOM_MODULE;
let root: Root;
let dom: { window: Window & typeof globalThis };
function button(label: string) {
  const scope = document.querySelector("dialog[open]") ?? document;
  const item = [...scope.querySelectorAll("button")].find(
    (b) => b.textContent === label && !b.closest("[hidden]"),
  );
  if (!item) throw new Error("Missing button " + label);
  return item;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
async function edit(value = "My edit") {
  const input = document.querySelector<HTMLTextAreaElement>("#settings-heroHeadline")!;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  return input;
}
async function settings(initialTab: "homepage" | "footer" | "history" = "homepage") {
  const { UnsavedChangesProvider } = await import("@/components/admin/ui/guarded-link");
  const { SettingsClient } = await import("@/components/admin/settings/settings-client");
  window.history.replaceState({}, "", "/admin/settings?tab=" + initialTab);
  const page = createElement(SettingsClient, {
    initial,
    initialTab,
    recentChanges: [],
    auditUnavailable: false,
    terms: [],
    termsUnavailable: false,
    allowCorrections: false,
    capabilities: { canManageAccounts: false, canManageEmail: false, canManageTerms: false },
  });
  await act(async () => root.render(createElement(UnsavedChangesProvider, null, page)));
}

it("requires Settings access before reading a version for reconciliation", async () => {
  const { readSiteSettingsForReviewAction } = await import("../app/(admin)/admin/settings/actions");
  mocks.access.mockRejectedValueOnce(new Error("Access denied"));
  await expect(readSiteSettingsForReviewAction()).rejects.toThrow("Access denied");
  expect(mocks.access).toHaveBeenCalledWith("settings");
  expect(mocks.review).not.toHaveBeenCalled();
});

describe.skipIf(!jsdomModule)("public settings recovery", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    mocks.read.mockResolvedValue(initial);
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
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

  it("blocks replay after a lost response until a versioned read and explicit review", async () => {
    mocks.save.mockRejectedValueOnce(new Error("lost"));
    await settings();
    const input = await edit();
    await click("Save changes");
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(button("Save changes").disabled).toBe(true);
    await edit("Revised");
    await act(async () => input.form!.requestSubmit());
    expect(mocks.save).toHaveBeenCalledOnce();
    mocks.review.mockResolvedValueOnce(DEFAULT_SITE_SETTINGS);
    await click("Reload");
    expect(mocks.access).toHaveBeenCalledWith("settings");
    expect(input.value).toBe("Revised");
    expect(button("Save changes").disabled).toBe(true);
    mocks.review.mockResolvedValueOnce({ ...initial, version: "v2", tagline: "New tagline" });
    await click("Reload");
    expect(button("Save changes").disabled).toBe(true);
    await click("Keep my edits");
    expect(input.value).toBe("Revised");
    expect(mocks.save).toHaveBeenCalledOnce();
    mocks.read.mockResolvedValue({ ...initial, version: "v2", tagline: "New tagline" });
    mocks.save.mockImplementation(async (data) => ({ ok: true, data, mode: "sandbox" }));
    await click("Save changes");
    expect(mocks.save.mock.calls[1][0]).toMatchObject({
      version: "v2",
      tagline: "New tagline",
      heroHeadline: "Revised",
    });
  });

  it("holds a slow review, preserves edits on read failure and prevents a same-field overwrite", async () => {
    mocks.save.mockResolvedValue({ ok: false, error: { code: "upstream_error", message: "Lost" } });
    await settings();
    const input = await edit();
    await click("Save changes");
    let fail!: (error: Error) => void;
    mocks.review.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    await click("Reload");
    expect(button("Reload").disabled).toBe(true);
    await act(async () => fail(new Error("read unavailable")));
    expect(input.value).toBe("My edit");
    expect(button("Save changes").disabled).toBe(true);
    mocks.review.mockResolvedValueOnce({ ...initial, version: "v2", heroHeadline: "Other edit" });
    await click("Reload");
    expect(document.querySelector("#settings-save-errors")?.textContent).toContain("Big headline");
    expect(document.querySelector("#settings-save-errors")?.textContent).not.toContain(
      "Keep my edits",
    );
    expect(input.value).toBe("My edit");
    await click("Use saved settings");
    expect(input.value).toBe("Other edit");
    expect(mocks.save).toHaveBeenCalledOnce();
  });

  it("does not replay a reset over a newer change to a previously default field", async () => {
    mocks.save.mockRejectedValueOnce(new Error("lost"));
    await settings("history");
    await click("Reset public homepage & lists");
    await click("Reset public homepage & lists");
    await click("Save changes");
    mocks.review.mockResolvedValueOnce({ ...initial, version: "v2", tagline: "Another edit" });
    await click("Reload");
    expect(document.querySelector("#settings-save-errors")?.textContent).not.toContain(
      "Keep my edits",
    );
    await click("Use saved settings");
    expect(document.querySelector<HTMLInputElement>('[name="resetAll"]')?.value).toBe("false");
    expect(document.querySelector<HTMLInputElement>('[name="tagline"]')?.value).toBe(
      "Another edit",
    );
    expect(mocks.save).toHaveBeenCalledOnce();
  });

  it("recognizes an applied write without submitting it again", async () => {
    mocks.save.mockResolvedValue({
      ok: false,
      error: { code: "upstream_error", message: "Lost", mutationApplied: true },
    });
    await settings();
    await edit();
    await click("Save changes");
    expect(button("Save changes").disabled).toBe(true);
    mocks.review.mockResolvedValue({ ...initial, version: "v2", heroHeadline: "My edit" });
    await click("Reload");
    await click("Use saved settings");
    expect(document.querySelector(".admin-settings-savebar")).toBeNull();
    expect(mocks.save).toHaveBeenCalledOnce();
  });

  it("limits reset to the advertised settings and scopes empty history", async () => {
    mocks.save.mockImplementation(async (data) => ({ ok: true, data, mode: "sandbox" }));
    await settings("history");
    await click("Reset public homepage & lists");
    await click("Reset public homepage & lists");
    await click("Save changes");
    expect(mocks.save.mock.calls[0][0]).toMatchObject({
      ...preserved,
      heroHeadline: DEFAULT_SITE_SETTINGS.heroHeadline,
      optionLists: initial.optionLists,
      attendancePrivacyNotice: initial.attendancePrivacyNotice,
    });
    expect(document.querySelector("#recent-changes")?.textContent).toContain("visible to you");
  });

  it("discards only after Leave on a confirmed intra-settings Back", async () => {
    await settings();
    const input = await edit();
    await click("Footer");
    await settings("footer");
    vi.spyOn(window.history, "go").mockImplementation(() => {});
    vi.spyOn(window.history, "back").mockImplementation(() => {});
    const pop = (tab: string) =>
      act(async () => {
        window.history.replaceState({}, "", "/admin/settings?tab=" + tab);
        window.dispatchEvent(new window.PopStateEvent("popstate", { state: {} }));
      });
    await pop("homepage");
    await pop("footer");
    expect(input.value).toBe("My edit");
    await click("Leave");
    await pop("homepage");
    await settings();
    expect(input.value).toBe("Original");
    expect(document.querySelector(".admin-settings-savebar")).toBeNull();
  });
});
