import { act, createElement as h } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_ATTENDANCE_PRIVACY_NOTICE as privacyNotice } from "@/domain/event-attendance-privacy";
import type { AttendanceEvent, AttendanceRecord } from "@/domain/event-attendance";
import type { EventExcuse } from "@/domain/event-excuses";
import { MyAttendance } from "@/components/event-attendance/my-attendance";
import { StudentCheckIn } from "@/components/event-attendance/student-check-in";
import { PinCheckIn } from "@/components/event-attendance/pin-check-in";
import { StudentExcuse } from "@/components/event-attendance/student-excuse";
import { ExcuseStatusLookup } from "@/components/event-attendance/excuse-status";
import { ExcusesTab } from "@/components/admin/event-attendance/excuses-tab";
import { EventAttendanceAdmin } from "@/components/admin/event-attendance/event-attendance-admin";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/event-attendance",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/admin/ui/page-title", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/server/admin/actions/attendance-settings-roster", () => ({
  loadSettingsRoster: vi.fn(),
  loadSettingsRosterSummary: vi.fn(),
}));

const opensAt = "2026-12-24T00:00:00Z";
const closesAt = "2026-12-24T02:00:00Z";
const now = Date.parse(opensAt) + 60000;
const session = { id: "am", title: "Morning", opensAt, closesAt };
const student = { studentId: "S-01", name: "Synthetic Student" };
const event: AttendanceEvent = {
  id: "demo",
  code: "sample",
  title: "Test assembly",
  status: "open",
  revision: 1,
  fields: ["name"],
  date: "2026-12-24",
  venue: "Hall",
  description: "",
  roster: [student],
  sessions: [session],
  selfCheckIn: true,
  privacyNotice,
};
const receipt = {
  reference: "FTEEX1:" + "a".repeat(43),
  student: { studentId: "••••01" },
  sessionIds: ["am"],
  status: "Rejected",
  canAppeal: true,
};
const send = vi.fn<typeof fetch>();
let root: Root;
let dom: { window: Window & typeof globalThis };
beforeAll(async () => {
  const { JSDOM } = await import(/* @vite-ignore */ process.env.FTE_JSDOM_MODULE!);
  dom = new JSDOM("<!doctype html><body></body>", {
    url: "https://synthetic.invalid/",
    pretendToBeVisual: true,
  });
  for (const key of [
    "window",
    "document",
    "navigator",
    "FormData",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
    "Node",
    "Element",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLDialogElement",
    "localStorage",
    "sessionStorage",
  ] as const)
    vi.stubGlobal(key, dom.window[key]);
  vi.stubGlobal("self", window);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", send);
  vi.stubGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  window.matchMedia = (media) => ({
    matches: false,
    media,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(async () => {
  send.mockReset();
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now });
  localStorage.clear();
  sessionStorage.clear();
  root = (await import("react-dom/client")).createRoot(
    document.body.appendChild(document.createElement("div")),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
afterAll(() => {
  dom.window.close();
  vi.unstubAllGlobals();
});
async function advance(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
async function mount(node: Parameters<Root["render"]>[0]) {
  await act(async () => root.render(node));
  await advance();
}
const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;
async function click(text: string) {
  await act(async () => button(text).click());
  await advance();
}
async function submit(form = document.querySelector("form")!) {
  await act(async () => {
    for (let i = 0; i < 2; i++)
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await advance();
}
function fill() {
  field("studentId").value = student.studentId;
  field("name").value = student.name;
}
const bodies = () =>
  send.mock.calls
    .filter(([, init]) => init?.method === "POST")
    .map(([, init]) => JSON.parse(String(init!.body)));

it.each(["Present", "Not required", "now Excused"])(
  "clamps page 2 after approval and reports %s for the resolved session",
  async (outcome) => {
    const excuses: EventExcuse[] = Array.from({ length: 51 }, (_, i) => ({
      id: String(i),
      eventId: event.id,
      reference: "sample-" + i,
      student: { studentId: "TEST-" + i },
      sessionIds: ["am"],
      reason: "Synthetic excuse",
      status: "Submitted",
      createdAt: opensAt,
      revision: 1,
    }));
    const last = excuses[50]!;
    const show = () =>
      mount(
        h(ExcusesTab, {
          event: { ...event, roster: outcome === "Not required" ? [] : [last.student] },
          excuses: [...excuses],
          records: outcome === "Present" ? [{ ...record, student: last.student }] : [],
          allowCorrections: false,
          deadline: closesAt,
          onChange: (updated: EventExcuse) => {
            excuses[50] = updated;
          },
          onRemove: vi.fn(),
          onCopyLink: vi.fn(),
        }),
      );
    await show();
    await click("Next");
    expect(document.querySelector("tbody")?.textContent).toContain("TEST-50");
    const opener = document.querySelector<HTMLButtonElement>(
      '[aria-label="Review TEST-50 · Submitted"]',
    )!;
    await act(async () => {
      opener.focus();
      opener.click();
    });
    send.mockResolvedValueOnce(
      Response.json({
        excuse: {
          ...last,
          status: "Approved",
          revision: 2,
          decision: {
            actor: "synthetic",
            approved: true,
            reason: "Approved by the reviewing officer.",
            at: opensAt,
          },
        },
      }),
    );
    await click("Approve excuse");
    await show();
    const notice = document.querySelector(".ea-excuse-statusline")!.textContent;
    expect(notice).toContain(outcome);
    if (outcome !== "now Excused") expect(notice).not.toContain("now Excused");
    await click("Close");
    expect(document.activeElement).toBe(button("Review next"));
    expect(document.querySelectorAll("tbody tr")).toHaveLength(50);
    expect(document.body.textContent).not.toContain("Nothing needs a decision");
    excuses[50]!.status = "Appealed";
    await show();
    expect(document.body.textContent).toContain("Page 1 of 2");
  },
);

async function lookup(status: string) {
  await mount(h(ExcuseStatusLookup, { event }));
  field("reference").value = receipt.reference;
  field("studentId").value = student.studentId;
  send.mockResolvedValueOnce(
    Response.json({ ...receipt, status, canAppeal: status === "Rejected" }),
  );
  await submit();
}
it.each(["Approved", "Appeal approved"])(
  "explains attendance precedence for %s",
  async (status) => {
    await lookup(status);
    const text = document.querySelector(".ea-confirm")!.textContent;
    expect(text).toContain("Present");
    expect(text).toContain("Not required");
    expect(text).not.toContain("sessions below are marked Excused");
  },
);

it("labels previous results throughout a refresh and only clears them on explicit pass rejection", async () => {
  await mount(h(MyAttendance, { code: event.code, token: "test" }));
  send.mockResolvedValueOnce(
    Response.json({ sessions: [{ ...session, state: "not-scanned" }], checkedAt: opensAt }),
  );
  await click("Check my attendance");
  const wait = Promise.withResolvers<Response>();
  send.mockReturnValueOnce(wait.promise);
  await click("Check my attendance");
  expect(document.querySelector("ul[data-stale]")?.getAttribute("aria-label")).toBe(
    "Previous attendance results",
  );
  expect(document.querySelector('[role="status"]')?.textContent).toContain("Checking again");
  await act(async () =>
    wait.resolve(
      Response.json(
        { error: "Attendance can't be checked right now. Try again shortly." },
        { status: 400 },
      ),
    ),
  );
  expect(document.querySelector("ul[data-stale]")?.textContent).toContain("Morning");
  expect(document.body.textContent).not.toContain("replaced");
  send.mockResolvedValueOnce(
    Response.json(
      {
        error: "We couldn't find this pass. It may have been replaced. Ask an officer at the desk.",
      },
      { status: 400 },
    ),
  );
  await click("Check my attendance");
  expect(document.querySelector("ul")).toBeNull();
  expect(document.body.textContent).toContain("replaced");
});

it.each([true, false])(
  "checks the original appeal before retrying a dropped reply (committed %s)",
  async (committed) => {
    await lookup("Rejected");
    await click("Appeal this decision");
    const statement = field("statement");
    const draft = "Please reconsider this synthetic excuse.";
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        statement,
        draft,
      );
      statement.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = statement.form!;
    send.mockRejectedValueOnce(new Error("dropped"));
    await submit(form);
    expect(document.activeElement?.textContent).toContain("couldn't confirm your appeal");
    const slow = Promise.withResolvers<Response>();
    send.mockReturnValueOnce(slow.promise);
    await submit(form);
    expect(bodies().map((b) => b.action)).toEqual(["status", "appeal", "status"]);
    await advance(15000);
    expect(statement.value).toBe(draft);
    expect(document.activeElement?.textContent).toContain("couldn't confirm your appeal");
    send.mockResolvedValueOnce(Response.json({ ...receipt, student: { studentId: "••••02" } }));
    await submit(form);
    expect(bodies().filter((b) => b.action === "appeal")).toHaveLength(1);
    expect(statement.value).toBe(draft);
    const accepted = { ...receipt, status: "Appealed", canAppeal: false };
    send
      .mockResolvedValueOnce(Response.json(committed ? accepted : receipt))
      .mockResolvedValueOnce(Response.json(accepted));
    await submit(form);
    await act(async () => slow.resolve(Response.json(receipt)));
    expect(bodies().map((b) => b.action)).toEqual([
      "status",
      "appeal",
      "status",
      "status",
      "status",
      ...(committed ? [] : ["appeal"]),
    ]);
    expect(document.activeElement?.textContent).toBe("Appeal sent");
    expect(field("statement")).toBeNull();
  },
);

it.each(["pin", "registration"])(
  "bounds %s through body parsing and ignores late success",
  async (mode) => {
    await mount(
      mode === "pin"
        ? h(PinCheckIn, { event, now })
        : h(StudentCheckIn, { event, initialTime: now }),
    );
    fill();
    if (mode === "pin") field("pin").value = "123456";
    const late = Promise.withResolvers<unknown>();
    const response = Response.json({});
    vi.spyOn(response, "json").mockReturnValueOnce(late.promise);
    send.mockResolvedValueOnce(response);
    await submit();
    await advance(15000);
    expect(send.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(bodies()).toHaveLength(1);
    expect(document.activeElement?.textContent).toContain("couldn't confirm");
    expect(field("studentId").value).toBe(student.studentId);
    await act(async () =>
      late.resolve(
        mode === "pin"
          ? { duplicate: false, checkedAt: opensAt, studentId: "••••01" }
          : { token: "FTE1:" + "x".repeat(43), registrationId: "reg", student: receipt.student },
      ),
    );
    expect(field("studentId").value).toBe(student.studentId);
    if (mode === "registration") {
      expect(button("Recover saved registration")).toBeDefined();
      send.mockRejectedValueOnce(new Error("offline"));
      await submit();
      expect(bodies()[1].credential).toBe(bodies()[0].credential);
      localStorage.setItem(`fte-event-pass:${event.code}:device`, "b".repeat(43));
      await submit();
      expect(bodies()).toHaveLength(2);
      expect(document.activeElement?.textContent).toContain("recovery key is unavailable");
    } else {
      expect(document.activeElement?.textContent).toContain("officer");
    }
  },
);

it.each([
  { type: "", valid: true },
  { type: "application/octet-stream", valid: true },
  { type: "", valid: false },
])(
  "checks the unchanged PDF before setting MIME ($type, valid $valid)",
  async ({ type, valid }) => {
    await mount(h(StudentExcuse, { event, closed: false, deadline: closesAt }));
    fill();
    field("sessionIds").checked = true;
    field("reason").value = "Synthetic evidence for missing class.";
    const data = valid ? "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF" : "renamed text";
    const file = new File([data], "proof.PDF", { type });
    const get = FormData.prototype.get;
    vi.spyOn(FormData.prototype, "get").mockImplementation(function (this: FormData, name) {
      return name === "attachment" ? file : get.call(this, name);
    });
    const read = vi.fn(function (this: { onload: () => void; result: string }, blob: File) {
      this.result = "data:" + blob.type + ";base64," + btoa(data);
      this.onload();
    });
    vi.stubGlobal(
      "FileReader",
      class {
        readAsDataURL = read;
      },
    );
    send.mockResolvedValueOnce(Response.json({ ...receipt, status: "Submitted" }));
    await submit();
    if (!valid) {
      expect(send).not.toHaveBeenCalled();
      expect(document.activeElement?.textContent).toContain("valid PDF");
      return;
    }
    expect(bodies()[0]?.attachment).toEqual({ base64: btoa(data), contentType: "application/pdf" });
    expect(await read.mock.calls[0]![0].text()).toBe(data);
  },
);

const record: AttendanceRecord = {
  id: "record",
  eventId: event.id,
  sessionId: session.id,
  student,
  checkedAt: opensAt,
  source: "manual",
};
async function correction(
  action: "manual" | "remove",
  afterWrite: () => Promise<Response>,
  stall = false,
) {
  let attempted = false;
  send.mockImplementation(async (url, init) => {
    if (init?.method === "POST") {
      attempted = true;
      if (stall) return new Promise(() => {});
      throw new Error("dropped");
    }
    if (String(url).includes("counts=")) return Response.json({ counts: {} });
    if (String(url).includes("rows=")) return new Promise(() => {});
    if (!String(url).includes("code=")) return Response.json({ events: [event] });
    return attempted ? afterWrite() : detail(action === "remove" ? [record] : []);
  });
  await mount(h(EventAttendanceAdmin, { defaultPrivacyNotice: privacyNotice }));
  await click(event.title);
  await click(action === "remove" ? "Remove" : "Manual correction");
  if (action === "manual") {
    fill();
    field("studentId").value = " s-01 ";
  }
  field("reason").value = "Synthetic correction";
  const form = field("reason").form!;
  await submit(form);
  return form;
}
function detail(records: AttendanceRecord[]) {
  return Response.json({ event, records, pins: [], serverNow: now, preparedDevices: 0 });
}
it.each([
  ["manual", false],
  ["remove", false],
  ["manual", true],
  ["remove", true],
] as const)(
  "reads the committed %s result after a lost reply without a second write (stall %s)",
  async (action, stall) => {
    const read = vi.fn(async () => detail(action === "manual" ? [record] : []));
    await correction(action, read, stall);
    if (stall) {
      await advance(15000);
      await advance(1);
    }
    expect(read).toHaveBeenCalledTimes(1);
    expect(bodies()).toHaveLength(1);
    expect(document.querySelector("dialog")).toBeNull();
    expect(document.activeElement?.textContent).toContain(
      action === "manual" ? "Attendance is recorded" : "record is no longer",
    );
    if (action === "manual") expect(field("studentId").value).toBe("");
  },
);
it.each(["manual", "remove"] as const)(
  "blocks %s writes after an inconclusive read and checks again without losing the reason",
  async (action) => {
    const read = vi
      .fn<() => Promise<Response>>()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(
        Response.json({
          event: { ...event, code: "wrong" },
          records: [],
          pins: [],
          serverNow: now,
          preparedDevices: 0,
        }),
      )
      .mockResolvedValueOnce(
        detail(action === "manual" ? [{ ...record, student: { studentId: "S-02" } }] : [record]),
      );
    const form = await correction(action, read);
    await advance(15000);
    expect(field("reason").value).toBe("Synthetic correction");
    expect(button("Check attendance")).toBeDefined();
    await submit(form);
    expect(bodies()).toHaveLength(1);
    await click("Check attendance");
    expect(button("Check attendance")).toBeDefined();
    await click("Check attendance");
    expect(bodies()).toHaveLength(1);
    expect(button("Check attendance")).toBeUndefined();
    expect(document.activeElement?.textContent).toContain(
      action === "manual" ? "No matching attendance" : "record is still",
    );
    expect(field("reason").value).toBe("Synthetic correction");
    expect(button(action === "manual" ? "Add attendance" : "Confirm removal").disabled).toBe(false);
  },
);
