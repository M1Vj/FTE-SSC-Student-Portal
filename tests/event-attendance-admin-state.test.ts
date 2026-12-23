import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ATTENDANCE_PRIVACY_NOTICE } from "@/domain/event-attendance-privacy";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/admin/event-attendance",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/admin/ui/page-title", () => ({ usePageTitle: () => {} }));
vi.mock("@/server/admin/actions/attendance-settings-roster", () => ({
  loadSettingsRoster: async () => ({ ok: false }),
  loadSettingsRosterSummary: async () => ({ ok: false }),
}));
import { EventAttendanceAdmin } from "@/components/admin/event-attendance/event-attendance-admin";

const jsdomModule = process.env.FTE_JSDOM_MODULE;
let dom: { window: Window & typeof globalThis } | undefined;
let root: Root | undefined;
let container: HTMLDivElement;

const event = (code: string, title: string) => ({
  id: `id-${code}`,
  code,
  revision: 1,
  title,
  date: "2026-12-23",
  venue: "Hall",
  description: "",
  status: "open",
  fields: ["name", "program"],
  sessions: [
    {
      id: `session-${code}`,
      title: "AM In",
      opensAt: "2026-12-23T00:00:00Z",
      closesAt: "2026-12-23T02:00:00Z",
    },
  ],
  roster: [{ studentId: `${code}-1`, name: `Student ${code}`, program: "BSEd" }],
  privacyNotice: DEFAULT_ATTENDANCE_PRIVACY_NOTICE,
});
const events = [event("a", "First event"), event("b", "Second event")];
const rowRequests: URLSearchParams[] = [];

async function mount(list: Promise<unknown> = Promise.resolve({ events })) {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://synthetic.invalid/admin/event-attendance",
    pretendToBeVisual: true,
  });
  for (const key of ["window", "document", "navigator", "FormData"] as const)
    vi.stubGlobal(key, key === "window" ? dom!.window : dom!.window[key]);
  vi.stubGlobal("self", dom!.window);
  dom!.window.matchMedia = () =>
    ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input, "https://synthetic.invalid");
    const query = url.searchParams;
    if (url.pathname.endsWith("/scanner"))
      return Response.json(
        query.has("counts")
          ? { counts: {} }
          : {
              registrations: [
                { id: "r", student: { studentId: `${query.get("code")}-1`, name: "Registered" } },
              ],
            },
      );
    if (!query.has("code")) return Response.json(await list);
    if (query.has("rows")) {
      rowRequests.push(query);
      return Response.json({ rows: [], total: 0, present: 0, absent: 0, excused: 0 });
    }
    return Response.json({
      event: events.find((item) => item.code === query.get("code")),
      records: [],
      pins: [],
      serverNow: Date.parse("2026-12-23T01:00:00Z"),
      preparedDevices: 0,
      excuses: [],
    });
  });
  container = document.createElement("div");
  document.body.append(container);
  // React picks its input events at import time, so load it after the DOM exists.
  const { createRoot } = await import("react-dom/client");
  root = createRoot(container);
  await act(async () =>
    root!.render(
      createElement(EventAttendanceAdmin, {
        defaultPrivacyNotice: DEFAULT_ATTENDANCE_PRIVACY_NOTICE,
      }),
    ),
  );
}
const press = async (selector: string, text: string) => {
  const found = [...container.querySelectorAll<HTMLElement>(selector)].find(
    (node) => node.textContent?.trim() === text,
  );
  if (!found) throw new Error(`Missing ${selector}: ${text}`);
  await act(async () => found.click());
};

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  dom = undefined;
  rowRequests.length = 0;
  vi.unstubAllGlobals();
});

describe.skipIf(!jsdomModule)("event attendance admin state", () => {
  it("does not claim there are no events while the list is still loading", async () => {
    const list = Promise.withResolvers<unknown>();
    await mount(list.promise);
    expect(container.textContent).not.toContain("No attendance events yet.");
    await act(async () => list.resolve({ events: [] }));
    expect(container.textContent).toContain("No attendance events yet.");
  });

  it("starts each event without the previous event's search or registrations", async () => {
    await mount();
    await press("button", "First event");
    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom!.window.HTMLInputElement.prototype, "value")!.set!.call(
        search,
        "leftover",
      );
      search.dispatchEvent(new dom!.window.Event("input", { bubbles: true }));
    });
    expect(rowRequests.at(-1)!.get("q")).toBe("leftover");
    await press('[role="tab"]', "Registrations");
    expect(container.textContent).toContain("a-1 · Registered");

    await press("a", "← All attendance events");
    rowRequests.length = 0;
    await press("button", "Second event");
    expect(rowRequests.length).toBeGreaterThan(0);
    expect(rowRequests.every((query) => query.get("q") === "" && query.get("code") === "b")).toBe(
      true,
    );
    expect(container.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe("");
    expect(container.textContent).not.toContain("a-1 · Registered");
  });

  it("offers a way back to the field that stopped the save", async () => {
    await mount();
    await press("button", "New attendance event");
    await act(async () =>
      container
        .querySelector("form")!
        .dispatchEvent(new dom!.window.Event("submit", { bubbles: true, cancelable: true })),
    );
    expect(document.activeElement?.textContent).toBe("Title is required.");
    await press("button", "Go to field");
    expect((document.activeElement as HTMLInputElement).labels?.[0]?.textContent).toMatch(/^Title/);
  });
});
