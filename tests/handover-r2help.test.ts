import { act, createElement as h } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dashboard from "../app/(admin)/admin/page";
import { TourProvider, useTour } from "@/components/admin/help/tour";
import { SettingsTabs } from "@/components/admin/settings/settings-tabs";
import { AdminIdentityProvider } from "@/components/admin/ui/admin-identity";

const state = vi.hoisted(() => ({
  path: "/admin",
  sections: ["dashboard", "records", "meetings", "messages", "finances"],
  store: {
    getCurrentTerm: vi.fn(),
    listRecords: vi.fn(),
    listMeetings: vi.fn(),
    listMessages: vi.fn(),
    listExpenses: vi.fn(),
    getFundsSummary: vi.fn(),
    listAudit: vi.fn(),
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => state.path, unstable_rethrow: vi.fn() }));
vi.mock("@/server/admin/get-store", () => ({ getAdminStore: () => state.store }));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: async () => ({
    sections: state.sections,
    isSuperAdmin: false,
    displayName: "Officer",
    email: "",
  }),
}));

const term = {
  id: "first",
  semester: "Midyear",
  academicYear: "2030-2031",
  startsOn: "2030-05-01",
  endsOn: "2030-07-01",
};
const render = async () => renderToStaticMarkup(await Dashboard());
const { store } = state;
describe("dashboard read boundaries", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    store.getCurrentTerm.mockResolvedValue(term);
    store.listRecords.mockResolvedValue([
      { id: "r", title: "Review minutes", status: "Needs review", docDate: "2030-06-05" },
    ]);
    store.listMeetings.mockResolvedValue([
      { id: "m", title: "Voting", date: "2099-06-02", timeLabel: "", location: "" },
    ]);
    store.listMessages.mockResolvedValue([
      { id: "inbox", topic: "Library", sender: "Reader", status: "New", date: "2030-06-05" },
    ]);
    store.listExpenses.mockResolvedValue([
      {
        receipt: "1",
        category: "Books",
        description: "Manual",
        amountCents: 100,
        status: "Approved",
        transactedOn: "2030-06-01",
      },
    ]);
    store.getFundsSummary.mockResolvedValue({ availableCents: 25600 });
    store.listAudit.mockResolvedValue([]);
  });

  it("pins records, expenses and balance together and explains calendar-day meetings", async () => {
    const html = await render();
    expect(store.listExpenses).toHaveBeenCalledWith(true, "first");
    expect(store.getFundsSummary).toHaveBeenCalledWith("first");
    expect(store.listRecords).toHaveBeenCalledWith("first");
    expect(html).toContain("Books");
    expect(html).toContain("No time listed");
    expect(html).toContain("Manila");
  });

  it("keeps working links and bars during independent outages and recovers on reload", async () => {
    store.listMeetings.mockRejectedValueOnce(new Error("private"));
    store.listRecords.mockRejectedValueOnce(new Error("private"));
    store.getFundsSummary.mockRejectedValueOnce(new Error("private"));
    const html = await render();
    expect(html).toContain("Library");
    expect(html).toContain("Books");
    expect(html).toContain("Records");
    expect(html).toContain("Meetings are temporarily unavailable");
    expect(html).toContain("Balance unavailable");
    expect(html).toContain("Reload dashboard");
    expect(html).not.toMatch(/No meetings scheduled|private|No tasks to show on your dashboard/);
    expect(await render()).toContain("Review minutes");
  });

  it("suppresses term links and totals if the term changes during a read", async () => {
    store.getCurrentTerm.mockResolvedValueOnce(term).mockResolvedValueOnce({ ...term, id: "next" });
    const html = await render();
    expect(html).toContain("Library");
    expect(html).toContain("term changed");
    expect(html).not.toMatch(/Review minutes|Manual|Books|Voting|256\.00|Midyear/);
  });

  it("shows an empty queue only after the failed task sources recover", async () => {
    for (const read of [store.listExpenses, store.listMessages, store.listRecords]) {
      read.mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce([]);
    }
    const html = await render();
    expect(html).toContain("Voting");
    expect(html).toContain("Reload dashboard");
    expect(html).toContain("The task list may be incomplete.");
    expect(html).not.toMatch(/No tasks to show on your dashboard|No spending|private/);
    const recovered = await render();
    expect(recovered).toContain("No tasks to show on your dashboard.");
    expect(recovered).not.toMatch(/The task list may be incomplete|Reload dashboard/);
  });

  it("never labels historical receipts with a current term namesake", async () => {
    store.listAudit.mockResolvedValue([
      {
        id: "audit",
        action: "expense.publish",
        entityType: "expense",
        entityId: "1",
        actor: "editor@example.invalid",
        occurredAt: "2024-06-01T12:00:00Z",
      },
    ]);
    const html = await render();
    expect(html).toContain("Someone published an expense");
    expect(html).not.toMatch(/published Manual|editor@/);
    expect(html).toContain("across terms");
  });
});

function settings(superAdmin: boolean, terms = false) {
  return h(SettingsTabs, {
    activeTab: terms ? "terms" : superAdmin ? "accounts" : "homepage",
    capabilities: {
      canManageTerms: superAdmin,
      canManageAccounts: superAdmin,
      canManageEmail: superAdmin,
    },
    dirty: {
      homepage: false,
      lists: false,
      footer: false,
      terms: false,
      history: false,
      "attendance-privacy": false,
    },
    onChange: vi.fn(),
    disabled: false,
    action: null,
    renderSiteForm: (children) => children,
    panels: {
      homepage: null,
      lists: null,
      footer: null,
      terms: null,
      history: null,
      "attendance-privacy": null,
      accounts: null,
      email: null,
    },
  });
}

it("limits contextual settings help to the active permitted panel", () => {
  const admin = renderToStaticMarkup(settings(true));
  expect(admin).toContain("About Officer accounts");
  expect(admin).toContain("Regenerate setup link replaces an existing link");
  const editor = renderToStaticMarkup(settings(false));
  expect(editor).toContain("About Homepage");
  expect(editor).not.toMatch(/setup link|Officer accounts|SMTP/);
});

it("warns about linked records in the visible Terms help before deletion", () => {
  const terms = renderToStaticMarkup(settings(true, true));
  expect(terms).toContain("About Terms");
  expect(terms).toMatch(/attendance and payment trees/i);
  expect(terms).toMatch(/registrations.*records/i);
  expect(terms).toMatch(/without this term link/i);
  expect(terms).toMatch(/within 7 days/i);
});

function Replay() {
  const tour = useTour();
  return h(
    "button",
    { id: "replay", disabled: !tour.available, onClick: () => tour.start() },
    "Replay",
  );
}

const jsdom = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdom)("manual tours", () => {
  let root: Root;
  let win: Window & typeof globalThis;
  const frames = new Map<number, FrameRequestCallback>();
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find((el) => el.textContent === name)!;
  const dialog = () => document.querySelector("[role=dialog]");
  async function flush() {
    const callbacks = [...frames.values()];
    frames.clear();
    await act(async () => {
      for (const cb of callbacks) cb(0);
    });
  }
  async function click(name: string) {
    await act(async () => button(name).click());
    await flush();
    await flush();
  }
  async function mount(path: string, superAdmin = false) {
    state.path = path;
    const children = h(TourProvider, {
      children: [
        h(Replay, { key: "trigger" }),
        h("div", { key: "page" }, path === "/admin/settings" ? settings(superAdmin) : null),
      ],
    });
    await act(async () =>
      root.render(
        h(AdminIdentityProvider, {
          identity: { displayName: "Officer", email: "", isSuperAdmin: superAdmin },
          children,
        }),
      ),
    );
    button("Replay").focus();
    await click("Replay");
  }
  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdom!);
    win = new JSDOM("<main></main>", { url: "https://example.invalid/admin" }).window;
    for (const key of [
      "window",
      "document",
      "getComputedStyle",
      "HTMLElement",
      "MutationObserver",
      "Node",
    ] as const)
      vi.stubGlobal(key, win[key]);
    let id = 0;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.set(++id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (key: number) => frames.delete(key));
    win.HTMLElement.prototype.scrollIntoView = vi.fn();
    win.HTMLElement.prototype.getBoundingClientRect = () => new win.DOMRect(30, 60, 200, 30);
    win.localStorage.setItem("fte-admin-tours-off", "1");
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.querySelector("main")!);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    frames.clear();
    win.close();
    vi.unstubAllGlobals();
  });

  it("offers a focusable fallback, Done and replay without anchors or storage opt-in", async () => {
    await mount("/admin/messages");
    expect(dialog()?.textContent).toContain("Step 1 of 1");
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await click("Done");
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button("Replay"));
    await click("Replay");
    expect(dialog()).toBeTruthy();
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await flush();
    expect(dialog()).toBeNull();
    expect(win.localStorage.getItem("fte-admin-tours-off")).toBe("1");
  });

  it.each([false, true])(
    "explains only the active settings tab for superAdmin=%s",
    async (admin) => {
      await mount("/admin/settings", admin);
      expect(dialog()?.textContent).toContain("Settings sections");
      await click("Next");
      expect(dialog()?.textContent).toContain(admin ? "setup link" : "public site tabs");
      if (!admin) expect(dialog()?.textContent).not.toMatch(/setup link|Officer accounts|SMTP/);
      await click("Done");
      expect(document.activeElement).toBe(button("Replay"));
    },
  );
});
