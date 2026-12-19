import { act, createElement, type AnchorHTMLAttributes } from "react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PaymentsList, type PayableSummary } from "@/components/admin/payments/payments-list";

function NavigationLink({ href, children }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return createElement("a", { href }, children);
}
vi.mock("next/link", () => ({ default: NavigationLink }));
vi.mock("@/components/admin/ui/guarded-link", () => ({
  GuardedLink: NavigationLink,
}));
vi.mock("@/components/admin/help/help-tip", () => ({ HelpTip: () => null }));
vi.mock("@/components/admin/settings/lists-context", () => ({
  useOptionSettings: () => ({}),
}));
vi.mock("@/domain/site-settings", () => ({
  optionLabel: (_settings: unknown, _key: string, value: string) => value,
}));
vi.mock("@/components/admin/ui", async () => ({
  ...(await import("@/components/admin/ui/core")),
  ...(await import("@/components/admin/ui/buttons")),
  ...(await import("@/components/admin/ui/scroll-table")),
  ...(await import("@/components/admin/ui/fields")),
  ...(await import("@/components/admin/ui/surface")),
  usePageTitle: () => undefined,
}));

const jsdomModule = process.env.FTE_JSDOM_MODULE;
function payable(id: string, title: string, status: PayableSummary["status"]): PayableSummary {
  return {
    id,
    version: 1,
    slug: id,
    title,
    status,
    description: "Fictional fixture",
    category: "merchandise",
    coverUrl: "",
    opensAt: "",
    closesAt: "",
    pricing: "fixed",
    priceCents: 100,
    minimumCents: 100,
    optionGroups: [],
    variants: [],
    maxQuantity: 1,
    perPayerLimit: 1,
    goods: true,
    identityFields: [],
    extraFields: [],
    methods: [],
    instructions: "",
    privacyContact: "",
    retentionNotice: "",
    submittedCents: 0,
    verifiedCents: 0,
    pendingCount: 0,
  };
}

// Load the DOM once before test timers start. Each case mounts and disposes its
// own root synchronously so no delayed React event can outlive the test window.
let testWindow: Window & typeof globalThis;
let createRoot: typeof import("react-dom/client").createRoot;

beforeAll(async () => {
  if (!jsdomModule) return;
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule);
  const dom = new JSDOM("", { url: "https://example.invalid/admin/payments" });
  testWindow = dom.window as Window & typeof globalThis;
  vi.stubGlobal("window", testWindow);
  vi.stubGlobal("document", testWindow.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  ({ createRoot } = await import("react-dom/client"));
});

afterAll(() => {
  try {
    testWindow?.close();
  } finally {
    vi.unstubAllGlobals();
  }
});

function withList(
  payables: PayableSummary[],
  check: (container: HTMLElement, win: Window & typeof globalThis) => void,
) {
  const container = testWindow.document.createElement("div");
  testWindow.document.body.append(container);
  const root = createRoot(container);

  try {
    act(() => root.render(createElement(PaymentsList, { payables })));
    check(container, testWindow);
  } finally {
    try {
      act(() => root.unmount());
    } finally {
      container.remove();
    }
  }
}

it.skipIf(!jsdomModule)(
  "Payables first use points to creating a collection, not clearing filters",
  () => {
    withList([], (container) => {
      const statuses = container.querySelectorAll('[role="status"]');
      expect(statuses).toHaveLength(1);
      expect(statuses[0].textContent).toBe("No collections yet.");
      const results = container.querySelector(
        '[role="region"][aria-label="Council payables results"]',
      )!;
      expect(results.querySelector("h3, h4")?.textContent).toBe("No collections yet");
      expect(
        [...results.querySelectorAll("a")]
          .find((a) => a.textContent === "Create your first payable")
          ?.getAttribute("href"),
      ).toBe("/admin/payments/new");
      expect(results.textContent).not.toContain("Clear filters");
    });
  },
);

it.skipIf(!jsdomModule)(
  "Payables search recovery keeps one announcement and restores Search focus",
  () => {
    withList(
      [payable("garden", "Garden supplies", "open"), payable("shirt", "Campus shirts", "draft")],
      (container, win) => {
        const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
        const filter = container.querySelector<HTMLSelectElement>("select")!;
        const announcement = container.querySelector('[role="status"]')!;
        const expectAnnouncement = (message: string) => {
          expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
          expect(container.querySelector('[role="status"]')).toBe(announcement);
          expect(announcement.textContent).toBe(message);
        };
        const present = (id: string) => container.querySelector(`a[href="/admin/payments/${id}"]`);
        expectAnnouncement("2 collections found.");
        expect(present("garden")).not.toBeNull();
        expect(present("shirt")).not.toBeNull();
        act(() => {
          filter.value = "draft";
          filter.dispatchEvent(new win.Event("change", { bubbles: true }));
        });
        expectAnnouncement("1 collection found.");
        expect(present("garden")).toBeNull();
        expect(present("shirt")).not.toBeNull();
        act(() => {
          search.focus();
          Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(
            search,
            "  synthetic no matching payable  ",
          );
          search.dispatchEvent(new win.Event("input", { bubbles: true }));
        });
        expectAnnouncement("No matching collections.");
        expect(present("garden")).toBeNull();
        expect(present("shirt")).toBeNull();
        const results = container.querySelector(
          '[role="region"][aria-label="Council payables results"]',
        )!;
        expect(results.querySelector("h3, h4")?.textContent).toBe("No matching collections");
        expect(results.textContent).not.toContain("Create your first payable");
        const clear = [...results.querySelectorAll("button")].find(
          (button) => button.textContent === "Clear filters",
        )!;
        expect(clear.closest('[role="status"]')).toBeNull();
        act(() => {
          clear.focus();
          clear.click();
        });
        expect(search.value).toBe("");
        expect(filter.value).toBe("");
        expect(win.document.activeElement).toBe(search);
        expectAnnouncement("2 collections found.");
        expect(present("garden")).not.toBeNull();
        expect(present("shirt")).not.toBeNull();
      },
    );
  },
);
