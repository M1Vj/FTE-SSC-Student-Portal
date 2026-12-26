import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ATTENDANCE_PRIVACY_NOTICE } from "@/domain/event-attendance-privacy";
import { EventAttendanceAdmin } from "@/components/admin/event-attendance/event-attendance-admin";
import { EventScanner } from "@/components/admin/event-attendance/event-scanner";
import { hashPass } from "@/domain/event-pass";

const camera = vi.hoisted(() => ({ decode: null as null | ((r: { data: string }) => void) }));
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

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/event-attendance",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/admin/ui/page-title", () => ({ usePageTitle: () => {} }));
vi.mock("@/server/admin/actions/attendance-settings-roster", () => ({
  loadSettingsRoster: async () => ({ ok: false }),
  loadSettingsRosterSummary: async () => ({ ok: false }),
}));
const store = vi.hoisted(() => ({
  readOfflineScope: vi.fn(),
  queuedAttempts: vi.fn(),
  acknowledge: vi.fn(),
  enqueueAttempt: vi.fn(),
  acknowledgeRetiredDevices: vi.fn(),
  clearOffline: vi.fn(),
  reserveOfflinePreparation: vi.fn(),
  confirmAttendance: vi.fn(),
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

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const attendance = {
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
const attempts = [{ attemptId: "pending", actor: "officer", code: "EV1" }];
const scope = { attempts, pendingReleases: [], pendingCount: 1, reviewCount: 0 };
const post = vi.fn();
const detail = vi.fn();
let root: Root;
let dom: { window: Window & typeof globalThis };
async function press(label: string) {
  const button = [...document.querySelectorAll("button")].find(
    (node) => node.textContent?.trim() === label,
  );
  expect(button, label).toBeDefined();
  await act(async () => button!.click());
}
async function scanner(event = attendance, now = Date.parse("2026-12-01T01:00Z")) {
  vi.setSystemTime(now);
  await act(async () => root.render(createElement(EventScanner, { event, actor: "officer" })));
}
async function admin() {
  await act(async () =>
    root.render(
      createElement(EventAttendanceAdmin, {
        defaultPrivacyNotice: DEFAULT_ATTENDANCE_PRIVACY_NOTICE,
      }),
    ),
  );
  await press("Demo event");
}
async function submitTwice(form: HTMLFormElement) {
  await act(async () => {
    for (let i = 0; i < 2; i++)
      form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  });
}

describe.skipIf(!jsdomModule)("attendance interruption recovery", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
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
    dom.window.matchMedia = () =>
      ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never;
    dom.window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    dom.window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    vi.stubGlobal("getComputedStyle", dom.window.getComputedStyle.bind(dom.window));
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) =>
      setTimeout(() => fn(0), 0),
    );
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    store.readOfflineScope.mockResolvedValue(scope);
    store.queuedAttempts.mockResolvedValue(attempts);
    store.reserveOfflinePreparation.mockResolvedValue({ deviceId: "device", attendanceVersion: 0 });
    store.confirmAttendance.mockResolvedValue(undefined);
    detail.mockImplementation(() =>
      Response.json({
        event: attendance,
        records: [],
        pins: [],
        serverNow: Date.now(),
        preparedDevices: 0,
      }),
    );
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return post(JSON.parse(String(init.body)));
      if (url.includes("counts=")) return Response.json({ counts: {} });
      if (url.includes("/scanner"))
        return Response.json({ registrations: [{ id: "r", student: { studentId: "test" } }] });
      if (url.includes("rows=")) return Response.json({ rows: [], total: 0 });
      if (url.includes("code=")) return detail();
      return Response.json({ events: [attendance] });
    });
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.body.appendChild(document.createElement("div")));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows unknown counts on read failure and restores saved scans after an offline retry", async () => {
    store.readOfflineScope.mockRejectedValueOnce(new Error("storage unavailable"));
    await scanner();
    expect(document.body.textContent).not.toContain("Saved on this phone: 0");
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await press("More");
    await press("Sync now");
    expect(document.body.textContent).toContain("Saved on this phone: 1");
    expect(document.body.textContent).toContain("Reconnect to sync");
    expect(post).not.toHaveBeenCalled();
  });

  it.each(
    [
      [{ attemptId: "other", status: "accepted" }],
      [{ attemptId: "pending", status: "unknown" }],
      [],
      [
        { attemptId: "pending", status: "accepted" },
        { attemptId: "pending", status: "rejected" },
      ],
    ].map((acks) => ({ acks })),
  )("keeps pending scans when the batch reply is invalid ($acks)", async ({ acks }) => {
    post.mockResolvedValueOnce(Response.json({ acks }));
    await scanner();
    await press("More");
    await press("Sync now");
    expect(store.acknowledge).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Sync paused");
    const accepted = [{ attemptId: "pending", status: "accepted" }];
    post.mockResolvedValueOnce(Response.json({ acks: accepted }));
    await press("More");
    await press("Sync now");
    expect(store.acknowledge).toHaveBeenCalledExactlyOnceWith(
      "officer",
      "EV1",
      accepted,
      expect.anything(),
    );
  });

  it("prevents a second preparation while the first is waiting for the server", async () => {
    const delayed = Promise.withResolvers<Response>();
    post.mockReturnValue(delayed.promise);
    await scanner();
    await press("More");
    await press("Prepare offline");
    await press("More");
    await press("Prepare offline");
    await act(async () => delayed.resolve(Response.json({ error: "Try again" }, { status: 400 })));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("keeps a confirmed correction successful when the detail refresh fails", async () => {
    await admin();
    await press("Manual correction");
    const form = document.querySelector<HTMLInputElement>('[name="studentId"]')!.form!;
    (form.elements.namedItem("studentId") as HTMLInputElement).value = "test";
    post.mockImplementation(() => Response.json({ record: { id: "saved" }, duplicate: false }));
    detail.mockRejectedValue(new Error("connection dropped"));
    await submitTwice(form);
    expect(post).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Attendance added");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "Refresh attendee table",
    );
    expect((form.elements.namedItem("studentId") as HTMLInputElement).value).toBe("");
  });

  it("submits only one irreversible pass replacement on rapid repeat", async () => {
    await admin();
    await press("Registrations");
    post.mockRejectedValue(new Error("connection dropped"));
    await submitTwice(document.querySelector<HTMLFormElement>(".ea-registration-item")!);
    expect(post).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Could not confirm");
  });

  it("retains the correction for verification when the server sends an incomplete success", async () => {
    await admin();
    await press("Manual correction");
    const student = document.querySelector<HTMLInputElement>('[name="studentId"]')!;
    student.value = "test";
    post.mockResolvedValueOnce(Response.json({ ok: false }));
    await submitTwice(student.form!);
    expect(post).toHaveBeenCalledTimes(1);
    expect(student.value).toBe("test");
    expect(document.body.textContent).toContain("Could not confirm the correction");
    expect(document.body.textContent).not.toContain("Attendance added");
  });

  it("preserves the pending device release without an explicit acknowledgement", async () => {
    store.readOfflineScope.mockResolvedValue({
      ...scope,
      attempts: [],
      pendingReleases: [{ deviceId: "device", releaseId: "release" }],
    });
    store.queuedAttempts.mockResolvedValue([]);
    post.mockImplementation(() => Response.json({ ok: false }));
    await scanner();
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ action: "clear-device" }));
    expect(store.acknowledgeRetiredDevices).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("waiting for server release");
  });

  it("distinguishes a committed clear from an interrupted follow-up read", async () => {
    store.readOfflineScope.mockResolvedValueOnce({ ...scope, attempts: [], pendingCount: 0 });
    await scanner();
    store.readOfflineScope.mockRejectedValueOnce(new Error("read interrupted"));
    await press("More");
    await press("Clear offline data");
    expect(store.clearOffline).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain(
      "Offline data was cleared, but current local status could not be re-checked",
    );
    expect(document.body.textContent).not.toContain("Saved on this phone: 0");
  });

  it("does not let a late registration list replace newer filtered results", async () => {
    await admin();
    const late = Promise.withResolvers<Response>();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockReturnValueOnce(late.promise);
    await press("Registrations");
    expect(fetchSpy.mock.calls[0]![0]).toContain("/scanner");
    document.querySelector<HTMLInputElement>('[name="q"]')!.value = "test";
    await press("Search");
    await act(async () =>
      late.resolve(
        Response.json({ registrations: [{ id: "old", student: { studentId: "old result" } }] }),
      ),
    );
    expect(document.querySelector(".ea-registration-list")?.textContent).toContain("test");
    expect(document.querySelector(".ea-registration-list")?.textContent).not.toContain(
      "old result",
    );
  });

  async function chooseSession(id: string) {
    const select = document.querySelector("select")!;
    await act(async () => {
      select.value = id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  async function findStudent() {
    await press("Find student");
    const input = document.querySelector<HTMLInputElement>("#ea-student-search")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "test",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("Search registrations");
    return document.querySelector<HTMLElement>(".ea-find")!;
  }

  it("hydrates a neutral selection across handover before choosing the new line", async () => {
    const { renderToString } = await import("react-dom/server");
    const { hydrateRoot } = await import("react-dom/client");
    const view = createElement(EventScanner, { event: attendance, actor: "officer" });
    vi.setSystemTime("2026-12-01T01:59:59Z");
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(view);
    expect(host.querySelector("select")!.value).toBe("");
    // JSDOM parses the muted attribute but does not initialize media playback state.
    const video = host.querySelector("video")!;
    video.muted = video.defaultMuted;
    vi.setSystemTime("2026-12-01T02:00Z");
    const onRecoverableError = vi.fn();
    const error = vi.spyOn(console, "error");
    let hydrated: Root | undefined;
    try {
      await act(async () => {
        hydrated = hydrateRoot(host, view, { onRecoverableError });
      });
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect(host.querySelector("select")!.value).toBe("s2");
    } finally {
      error.mockRestore();
      await act(async () => hydrated?.unmount());
    }
  });

  it("reloads on the only open session at handover despite a stale event date and submits the visible lookup session", async () => {
    const event = { ...attendance, date: "2025-01-01" };
    const now = Date.parse("2026-12-01T02:00Z");
    await scanner(event, now);
    await chooseSession("s1");
    await press("Switch to Morning");
    await chooseSession("s2");
    await press("Switch to Afternoon");
    expect(document.querySelector("select")!.value).toBe("s2");
    await act(async () => root.render(null));
    await scanner(event, now);
    expect(document.querySelector("select")!.value).toBe("s2");
    const lookup = await findStudent();
    expect(lookup.textContent).toContain("Session: Afternoon");
    post.mockResolvedValueOnce(Response.json({ error: "Session is closed" }, { status: 400 }));
    await press("Record test");
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sessionId: "s2", registrationId: "r" }),
    );
    expect(document.querySelector(".ea-scan-error")?.textContent).toContain("Afternoon is closed");
    expect(store.enqueueAttempt).not.toHaveBeenCalled();
  });

  it.each(["door", "desk"])(
    "reviews an apparently open alternative from %s without submitting or losing the lookup",
    async (mode) => {
      await scanner(attendance, Date.parse("2026-12-01T02:00Z"));
      await chooseSession("s1");
      await press("Switch to Morning");
      if (mode === "desk")
        await act(async () =>
          document.querySelector<HTMLInputElement>('input[value="desk"]')!.click(),
        );
      const lookup = await findStudent();
      expect(lookup.textContent).toContain("clock");
      const review = [...lookup.querySelectorAll("button")].find(
        (node) => node.textContent === "Review switch to Afternoon",
      )!;
      expect(review).toBeDefined();
      await act(async () => review.click());
      expect(document.querySelectorAll("dialog[open]")).toHaveLength(1);
      expect(document.querySelector("select")!.value).toBe("s1");
      await press("Cancel");
      expect(document.querySelector("select")!.value).toBe("s1");
      expect(lookup.querySelector<HTMLButtonElement>(".ea-find-match button")!.disabled).toBe(
        false,
      );
      await act(async () => review.click());
      await press("Switch to Afternoon");
      expect(document.querySelector("select")!.value).toBe("s2");
      expect(lookup.textContent).toContain("Session: Afternoon");
      expect(lookup.textContent).not.toContain("appears closed");
      expect(post).not.toHaveBeenCalled();
      post.mockResolvedValueOnce(Response.json({ error: "Session is closed" }, { status: 400 }));
      await press("Record test");
      expect(post).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ sessionId: "s2", registrationId: "r" }),
      );
      expect(store.enqueueAttempt).not.toHaveBeenCalled();
    },
  );

  it("lets the server decide when the officer confirms a different line than the clock suggests", async () => {
    await scanner(attendance, Date.parse("2026-12-01T02:00Z"));
    await chooseSession("s1");
    expect(document.querySelector("dialog[open]")?.textContent).toContain("clock");
    await press("Switch to Morning");
    await findStudent();
    post.mockResolvedValueOnce(
      Response.json({
        duplicate: false,
        record: { id: "record", sessionId: "s1", student: { studentId: "test" } },
      }),
    );
    await press("Record test");
    expect(post).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sessionId: "s1" }));
    expect(document.querySelector(".ea-scan-recorded")).not.toBeNull();
  });

  it("requires confirmation again after reload when both sessions are open", async () => {
    const event = {
      ...attendance,
      sessions: attendance.sessions.map((s) => ({ ...s, opensAt: "2026-12-01T00:00Z" })),
    };
    await scanner(event);
    expect(document.querySelector("select")!.value).toBe("");
    await chooseSession("s2");
    await press("Cancel");
    expect(document.querySelector("select")!.value).toBe("");
    await chooseSession("s2");
    await press("Switch to Afternoon");
    expect(document.querySelector("select")!.value).toBe("s2");
    await act(async () => root.render(null));
    await scanner(event);
    expect(document.querySelector("select")!.value).toBe("");
    await press("Start camera");
    expect(camera.decode).toBeNull();
    const lookup = await findStudent();
    expect(lookup.textContent).toContain("Choose and confirm");
    expect(lookup.querySelector<HTMLButtonElement>(".ea-find-match button")!.disabled).toBe(true);
    await press("Not in this list? Record a walk-in");
    expect(lookup.querySelector(".ea-walkin")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("explains when no session is open and still permits an officer to confirm if the phone clock is wrong", async () => {
    await scanner(attendance, Date.parse("2026-12-01T05:00Z"));
    expect(document.querySelector("select")!.value).toBe("");
    expect(document.querySelector(".ea-scanner-session")?.textContent).toContain("No session");
    expect(document.querySelector(".ea-scanner-session")?.textContent).toContain("correction");
    await chooseSession("s2");
    await press("Switch to Afternoon");
    await press("Start camera");
    expect(document.querySelector(".ea-scan-ready")?.textContent).toContain("Afternoon");
    expect(document.querySelector(".ea-scan-ready")?.textContent).toContain("correction");
    post.mockResolvedValueOnce(Response.json({ error: "Session is closed" }, { status: 400 }));
    await act(async () => camera.decode!({ data: `FTE1:${"Q".repeat(32)}` }));
    expect(post).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sessionId: "s2" }));
  });

  it("keeps a live line through close and directs lookup and walk-ins to the open session", async () => {
    vi.useFakeTimers();
    store.queuedAttempts.mockResolvedValue([]);
    store.readOfflineScope.mockResolvedValue({ ...scope, attempts: [] });
    await scanner(attendance, Date.parse("2026-12-01T01:59:59Z"));
    await press("Start camera");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(document.querySelector("select")!.value).toBe("s1");
    const ready = document.querySelector(".ea-scan-ready")!.textContent;
    expect(ready).toContain("Morning");
    expect(ready).toContain("Afternoon");
    const lookup = await findStudent();
    expect(lookup.textContent).toContain("Session: Morning");
    expect(lookup.textContent).toContain("Afternoon");
    await press("Not in this list? Record a walk-in");
    expect(lookup.querySelector(".ea-walkin")?.textContent).toContain("Afternoon");
    expect(post).not.toHaveBeenCalled();
  });

  it("names the sole session in the desk and explains a server-side walk-in closure", async () => {
    await scanner({ ...attendance, sessions: attendance.sessions.slice(0, 1) });
    await act(async () => document.querySelector<HTMLInputElement>('input[value="desk"]')!.click());
    const lookup = await findStudent();
    expect(lookup.textContent).toContain("Session: Morning");
    await press("Not in this list? Record a walk-in");
    const walkin = lookup.querySelector<HTMLFormElement>(".ea-walkin")!;
    walkin.querySelector<HTMLInputElement>('[name="walkin-studentId"]')!.value = "test";
    walkin.querySelector<HTMLInputElement>('[name="idChecked"]')!.checked = true;
    post.mockResolvedValueOnce(
      Response.json(
        { error: "Check-in is outside the session window or closed." },
        { status: 400 },
      ),
    );
    await press("Record walk-in for Morning");
    expect(post).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ action: "walkin", sessionId: "s1" }),
    );
    expect(walkin.querySelector('[role="alert"]')?.textContent).toContain("Morning is closed");
    expect(walkin.querySelector('[role="alert"]')?.textContent).toContain("correction");
  });

  it("keeps a removed selection empty even when a newer offline revision has one open session", async () => {
    store.readOfflineScope.mockResolvedValue({
      ...scope,
      snapshot: {
        ...attendance,
        actor: "officer",
        deviceId: "device",
        revision: 2,
        expiresAt: "2026-12-02T00:00Z",
        sessions: [{ ...attendance.sessions[0], id: "replacement", title: "Replacement" }],
      },
    });
    await scanner();
    expect(document.querySelector("select")!.value).toBe("");
    expect(document.querySelector(".ea-scanner-session")?.textContent).toContain("Replacement");
    await chooseSession("replacement");
    await press("Switch to Replacement");
    expect(document.querySelector("select")!.value).toBe("replacement");
  });

  it("keeps online confirmation after a local marker failure and pauses offline intake", async () => {
    await scanner();
    await press("Start camera");
    store.confirmAttendance.mockRejectedValueOnce(new Error("storage full"));
    post.mockResolvedValueOnce(
      Response.json({
        duplicate: false,
        record: { id: "one", eventId: "one", sessionId: "s1", student: { studentId: "sample" } },
      }),
    );
    await act(async () => camera.decode!({ data: `FTE1:${"A".repeat(32)}` }));
    expect(document.querySelector(".ea-scan-recorded")).not.toBeNull();
    expect(document.body.textContent).toContain("prepare again before scanning offline");
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    vi.setSystemTime(Date.now() + 3000);
    await act(async () => camera.decode!({ data: `FTE1:${"B".repeat(32)}` }));
    expect(document.querySelector(".ea-scan-error")?.textContent).toContain("prepare again");
    expect(store.enqueueAttempt).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("prevents repeat undo and retains the action after an unconfirmed reply", async () => {
    await scanner();
    await press("Start camera");
    post.mockResolvedValueOnce(
      Response.json({
        duplicate: false,
        record: {
          id: "first",
          eventId: "one",
          sessionId: "s1",
          student: { studentId: "example" },
        },
      }),
    );
    await act(async () => camera.decode!({ data: `FTE1:${"C".repeat(32)}` }));
    post.mockResolvedValueOnce(Response.json({ ok: false }));
    const undo = document.querySelector<HTMLButtonElement>(".ea-scanner-undo")!;
    await act(async () => {
      undo.click();
      undo.click();
    });
    expect(post).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).toContain("Undo was not confirmed");
    expect(store.confirmAttendance).toHaveBeenCalledExactlyOnceWith(
      "officer",
      "EV1",
      expect.objectContaining({ eventId: "one", sessionId: "s1", studentId: "example" }),
      "recorded",
      expect.anything(),
    );
    post.mockResolvedValueOnce(Response.json({ ok: true }));
    await press("Undo last scan");
    expect(document.body.textContent).toContain("Undone: example");
    expect(store.confirmAttendance).toHaveBeenLastCalledWith(
      "officer",
      "EV1",
      expect.objectContaining({ eventId: "one", sessionId: "s1", studentId: "example" }),
      "undone",
      expect.anything(),
    );
    expect(document.querySelector(".ea-scanner-undo")).toBeNull();
  });

  it("retries a failed list without first declaring the event list empty", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("interrupted"));
    await act(async () =>
      root.render(
        createElement(EventAttendanceAdmin, {
          defaultPrivacyNotice: DEFAULT_ATTENDANCE_PRIVACY_NOTICE,
        }),
      ),
    );
    expect(document.body.textContent).not.toContain("No attendance events yet");
    await press("Retry loading attendance events");
    expect(document.body.textContent).toContain("Demo event");
  });

  it("ignores camera frames during manual lookup and removes stale record actions on edit", async () => {
    await scanner();
    await press("Start camera");
    await press("Find student");
    const input = document.querySelector<HTMLInputElement>("#ea-student-search")!;
    async function edit(value: string) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    await edit("test");
    await press("Search registrations");
    expect(document.body.textContent).toContain("Record test");
    await edit("another");
    expect(document.body.textContent).not.toContain("Record test");
    await act(async () => camera.decode!({ data: `FTE1:${"A".repeat(32)}` }));
    expect(post).not.toHaveBeenCalled();
  });

  it("transfers keyboard focus from Start to the active scanner session", async () => {
    await scanner();
    const start = [...document.querySelectorAll("button")].find(
      (node) => node.textContent?.trim() === "Start camera",
    )!;
    start.focus();
    await press("Start camera");
    expect(document.activeElement).toBe(document.querySelector(".ea-scanner-session"));
    expect(document.activeElement?.textContent).toContain("Scanning Morning");
  });

  it("holds a live QR across a session switch until explicit resume", async () => {
    await scanner();
    await press("Start camera");
    const frame = { data: `FTE1:${"B".repeat(32)}` };
    post.mockResolvedValueOnce(Response.json({ error: "Not registered" }, { status: 400 }));
    await act(async () => camera.decode!(frame));
    expect(post).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sessionId: "s1" }));
    post.mockClear();
    await chooseSession("s2");
    await act(async () => camera.decode!(frame));
    expect(post).not.toHaveBeenCalled();
    await press("Switch to Afternoon");
    post.mockResolvedValueOnce(Response.json({ error: "Session is closed" }, { status: 400 }));
    await act(async () => camera.decode!(frame));
    expect(post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Scanning paused");
    await press("Resume scanning");
    expect(document.activeElement).toBe(document.querySelector(".ea-scanner-session"));
    expect(document.activeElement?.textContent).toContain("Scanning Afternoon");
    await act(async () => camera.decode!(frame));
    expect(post).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sessionId: "s2" }));
    expect(document.querySelector(".ea-scan-error")?.textContent).toContain("Afternoon is closed.");
    expect(store.enqueueAttempt).not.toHaveBeenCalled();
  });

  it("marks a synced count stale until a valid poll started after acceptance returns", async () => {
    vi.useFakeTimers();
    const old = Promise.withResolvers<Response>();
    const request = vi.spyOn(globalThis, "fetch").mockReturnValueOnce(old.promise);
    await scanner();
    expect(request.mock.calls[0]![0]).toContain("counts=");
    post.mockResolvedValueOnce(
      Response.json({ acks: [{ attemptId: "pending", status: "accepted" }] }),
    );
    await act(async () => window.dispatchEvent(new Event("online")));
    store.queuedAttempts.mockResolvedValue([]);
    store.readOfflineScope.mockResolvedValue({ ...scope, attempts: [], pendingCount: 0 });
    const summary = () => document.querySelector(".ea-scanner-session")!.textContent;
    expect(document.body.textContent).toContain("Synced: 1 accepted");
    expect(summary()).toContain("Count may be out of date");
    await act(async () => old.resolve(Response.json({ counts: { s1: 0 } })));
    expect(summary()).toContain("Count may be out of date");
    request.mockRejectedValueOnce(new TypeError("offline"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7000);
    });
    expect(summary()).toContain("Count may be out of date");
    request.mockResolvedValueOnce(Response.json({ counts: { s1: -1 } }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7000);
    });
    expect(summary()).toContain("Count may be out of date");
    request.mockResolvedValueOnce(Response.json({ counts: { s1: 1 } }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7000);
    });
    expect(summary()).toContain("1 recorded");
    expect(summary()).not.toContain("Count may be out of date");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("keeps the last successful batch summary when a manual sync follows automatic sync", async () => {
    await scanner();
    post.mockResolvedValueOnce(
      Response.json({ acks: [{ attemptId: "pending", status: "accepted" }] }),
    );
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(document.body.textContent).toContain("Synced: 1 accepted");
    store.queuedAttempts.mockResolvedValue([]);
    store.readOfflineScope.mockResolvedValue({ ...scope, attempts: [], pendingCount: 0 });
    await press("More");
    await press("Sync now");
    expect(document.body.textContent).toContain("Synced: 1 accepted");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each([400, 429])(
    "never queues a known %i rejection with an interrupted JSON body",
    async (status) => {
      const data = `FTE1:${"X".repeat(32)}`;
      const now = Date.parse("2026-12-01T01:00Z");
      store.readOfflineScope.mockResolvedValue({
        ...scope,
        activeDeviceId: "device",
        snapshot: {
          ...attendance,
          actor: "officer",
          deviceId: "device",
          eventId: "one",
          recordedKeys: [],
          preparedAt: new Date(now - 5000).toISOString(),
          expiresAt: new Date(now + 60000).toISOString(),
          sessions: [
            {
              id: "s1",
              opensAt: new Date(now - 10000).toISOString(),
              closesAt: new Date(now + 60000).toISOString(),
            },
          ],
          registrations: [
            { id: "r", passHash: await hashPass(data), student: { studentId: "test" } },
          ],
        },
      });
      post.mockResolvedValueOnce(
        new Response("{", { status, headers: { "Content-Type": "application/json" } }),
      );
      await scanner();
      await press("Start camera");
      await act(async () => camera.decode!({ data }));
      expect(store.enqueueAttempt).not.toHaveBeenCalled();
      expect(document.querySelector(".ea-scan-error")).not.toBeNull();
    },
  );

  it.each([502, 503, 504])(
    "queues the original capture across a delayed %i and labels repeat frames pending",
    async (status) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const start = Date.parse("2026-12-01T01:59:59Z");
      vi.setSystemTime(start);
      const data = `FTE1:${"Z".repeat(32)}`;
      const snapshot = {
        ...attendance,
        eventId: "one",
        actor: "officer",
        deviceId: "device",
        preparedAt: "2026-12-01T00:00Z",
        expiresAt: "2026-12-02T00:00Z",
        recordedKeys: [],
        registrations: [
          {
            id: "r",
            passHash: await hashPass(data),
            student: { studentId: "test", name: "Example" },
          },
        ],
      };
      const prepared = { ...scope, snapshot, activeDeviceId: "device", attempts: [] };
      store.readOfflineScope.mockResolvedValue(prepared);
      store.enqueueAttempt.mockImplementation(async (attempt) => {
        store.readOfflineScope.mockResolvedValue({ ...prepared, attempts: [attempt] });
        store.queuedAttempts.mockResolvedValue([attempt]);
        return "saved";
      });
      post.mockImplementation(() => {
        vi.setSystemTime(start + 2000);
        return status === 502
          ? new Response("Gateway error", { status })
          : Response.json({ error: "Unavailable" }, { status });
      });
      await scanner(attendance, start);
      await press("Start camera");
      await act(async () => camera.decode!({ data }));
      expect(store.enqueueAttempt).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          sessionId: "s1",
          attemptId: post.mock.calls[0]![0].attemptId,
          capturedAt: new Date(start).toISOString(),
        }),
        expect.anything(),
        "device",
      );
      await act(async () => camera.decode!({ data }));
      expect(document.body.textContent).toContain(
        "Waiting for sync. Attendance is not confirmed yet.",
      );
      expect(document.body.textContent).not.toContain("Already counted:");
      expect(post).toHaveBeenCalledTimes(1);
    },
  );
});
