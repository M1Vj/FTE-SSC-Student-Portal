import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventScanner } from "@/components/admin/event-attendance/event-scanner";
import { DEFAULT_ATTENDANCE_PRIVACY_NOTICE } from "@/domain/event-attendance-privacy";
import { hashPass } from "@/domain/event-pass";

const camera = vi.hoisted(() => ({
  decode: null as null | ((frame: { data: string }) => void | Promise<void>),
}));
vi.mock("qr-scanner", () => ({
  default: class {
    constructor(_video: HTMLVideoElement, decode: typeof camera.decode) {
      camera.decode = decode;
    }
    async start() {}
    destroy() {
      camera.decode = null;
    }
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/event-attendance",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/admin/ui/page-title", () => ({ usePageTitle: () => {} }));

const store = vi.hoisted(() => ({
  readOfflineScope: vi.fn(),
  queuedAttempts: vi.fn(),
  enqueueAttempt: vi.fn(),
  createScannerSession: () => ({
    initialize: async () => true,
    isCurrent: () => true,
    verify: async () => true,
    subscribe: () => () => {},
    writeGuard: () => ({ canWrite: () => true }),
  }),
}));
vi.mock("@/components/admin/event-attendance/offline-store", async (original) => ({
  ...(await original<object>()),
  ...store,
}));

const now = "2026-12-01T01:00Z";
const event = {
  id: "one",
  code: "EV1",
  title: "Demo event",
  revision: 1,
  status: "open" as const,
  description: "",
  date: "2026-12-01",
  venue: "Hall",
  fields: [],
  roster: [],
  sessions: [
    { id: "s1", title: "Morning", opensAt: "2026-12-01T00:00Z", closesAt: "2026-12-01T02:00Z" },
    { id: "s2", title: "Afternoon", opensAt: "2026-12-01T02:00Z", closesAt: "2026-12-01T05:00Z" },
  ],
  privacyNotice: DEFAULT_ATTENDANCE_PRIVACY_NOTICE,
};
const frame = { data: "FTE1:" + "A".repeat(32) };
const post = vi.fn();
const jsdomModule = process.env.FTE_JSDOM_MODULE;

function button(name: string) {
  return [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === name);
}

async function press(name: string) {
  const target = button(name);
  expect(target, name).toBeDefined();
  await act(async () => target!.click());
}

describe.skipIf(!jsdomModule)("scanner station and throttle recovery", () => {
  let root: Root;
  let dom: { window: Window & typeof globalThis };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.setSystemTime(new Date(now));
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/admin/event-attendance",
      pretendToBeVisual: true,
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "FormData",
      "HTMLElement",
      "Node",
      "Element",
      "HTMLDialogElement",
      "HTMLInputElement",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
    ] as const)
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    vi.stubGlobal("self", dom.window);
    vi.stubGlobal("MediaStream", class {});
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) =>
      setTimeout(() => fn(0), 0),
    );
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
    dom.window.matchMedia = () =>
      ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never;
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    store.queuedAttempts.mockResolvedValue([]);
    store.readOfflineScope.mockResolvedValue({
      attempts: [],
      pendingReleases: [],
      pendingCount: 0,
      reviewCount: 0,
      activeDeviceId: "device",
      snapshot: {
        ...event,
        actor: "officer",
        deviceId: "device",
        eventId: event.id,
        recordedKeys: [],
        preparedAt: new Date(Date.parse(now) - 5_000).toISOString(),
        expiresAt: new Date(Date.parse(now) + 60_000).toISOString(),
        registrations: [
          { id: "r", passHash: await hashPass(frame.data), student: { studentId: "test" } },
        ],
      },
    });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return post(JSON.parse(String(init.body)));
      return url.includes("counts=")
        ? Response.json({ counts: {} })
        : Response.json({ registrations: [] });
    });
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () => root.render(createElement(EventScanner, { event, actor: "officer" })));
    await press("Start camera");
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(["html", "empty"])("keeps the camera and queue intact on a %s 429", async (kind) => {
    post.mockResolvedValueOnce(
      kind === "html"
        ? new Response("<p>Limited</p>", { status: 429, headers: { "Content-Type": "text/html" } })
        : new Response(null, { status: 429 }),
    );
    await act(async () => camera.decode!(frame));
    expect(document.querySelector(".ea-scan-error")?.textContent).toContain("Too many scans");
    expect(camera.decode).not.toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
    expect(store.enqueueAttempt).not.toHaveBeenCalled();
  });

  it("stops capture on Help desk entry and requires Start after returning to Door", async () => {
    const lateFrame = camera.decode!;
    const station = (value: string) =>
      document.querySelector<HTMLInputElement>(`input[name="scanner-mode"][value="${value}"]`)!;
    await act(async () => station("desk").click());
    await act(async () => lateFrame(frame));
    expect(camera.decode).toBeNull();
    expect(post).not.toHaveBeenCalled();
    expect(button("Start camera")).toBeUndefined();
    expect(document.querySelector("#ea-student-search")).not.toBeNull();
    await act(async () => station("door").click());
    expect(camera.decode).toBeNull();
    await press("Start camera");
    expect(camera.decode).not.toBeNull();
  });

  it("waits for explicit clear-frame acknowledgment after switching sessions", async () => {
    const select = document.querySelector("select")!;
    await act(async () => {
      select.value = "s2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await press("Switch to Afternoon");
    await act(async () => camera.decode!(frame));
    expect(post).not.toHaveBeenCalled();
    const description = button("Resume scanning")?.getAttribute("aria-describedby");
    expect(document.getElementById(description ?? "")?.textContent).toContain(
      "Remove the previous pass",
    );
    await press("Resume scanning");
    post.mockResolvedValueOnce(Response.json({ error: "Session is closed" }, { status: 400 }));
    await act(async () => camera.decode!({ data: "FTE1:" + "B".repeat(32) }));
    expect(post).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sessionId: "s2" }));
    expect(store.enqueueAttempt).not.toHaveBeenCalled();
  });
});
