import { act, createElement, type AnchorHTMLAttributes } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicAttendanceEvent } from "@/domain/event-attendance";
import { StudentCheckIn } from "@/components/event-attendance/student-check-in";
import { StudentExcuse } from "@/components/event-attendance/student-excuse";
import { ExcuseStatusLookup } from "@/components/event-attendance/excuse-status";
import { MyAttendance } from "@/components/event-attendance/my-attendance";
import { PinCheckIn } from "@/components/event-attendance/pin-check-in";
import { PassCard } from "@/components/event-attendance/pass-card";
import { attendanceActions, eventAttendanceHref } from "@/domain/student-services";

vi.mock("next/link", () => ({
  default: ({ href, children }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
    createElement("a", { href }, children),
}));

const opensAt = "2026-12-23T23:00:00Z";
const closesAt = "2026-12-24T01:00:00Z";
const now = Date.parse(closesAt) - 60_000;
const session = { id: "morning", title: "Morning", opensAt, closesAt };
const event: PublicAttendanceEvent = {
  code: "synthetic",
  title: "Assembly",
  venue: "Hall",
  description: "",
  date: "2026-12-24",
  status: "open",
  fields: ["name"],
  selfCheckIn: true,
  sessions: [session],
};
const reference = "FTEEX1:" + "x".repeat(43);
const receipt = {
  reference,
  student: { studentId: "••••01" },
  sessionIds: [session.id],
  status: "Submitted",
  canAppeal: false,
};
const jsdomModule = process.env.FTE_JSDOM_MODULE;
it("offers records after closing only for verified published associations, behind live tasks", () => {
  const ended = { ...event, status: "closed" as const, excuseDeadline: closesAt };
  const later = Date.parse(closesAt) + 1;
  const link = {
    publicEventId: "published",
    status: ended.status,
    code: ended.code,
    actions: attendanceActions(ended, later),
  };
  expect(eventAttendanceHref([link], "published", true, later)).toBe(
    "/attend/synthetic?mode=registration",
  );
  expect(eventAttendanceHref([link], "other", true, later)).toBeNull();
  expect(eventAttendanceHref([link], "published", false, later)).toBeNull();
  expect(eventAttendanceHref([{ ...link, status: "draft" }], "published", true, later)).toBeNull();
  expect(
    eventAttendanceHref([{ ...link, actions: undefined }], "published", true, later),
  ).toBeNull();
  expect(
    eventAttendanceHref(
      [link, { ...link, code: "live", status: "open", actions: attendanceActions(event, now) }],
      "published",
      true,
      now,
    ),
  ).toBe("/attend/live");
});
describe.skipIf(!jsdomModule)("student attendance handover", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root;
  const send = vi.fn<typeof fetch>();
  beforeAll(async () => {
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => typeof dom;
    };
    dom = new JSDOM("<!doctype html><body></body>", { url: "https://synthetic.invalid/" });
    for (const key of [
      "window",
      "document",
      "navigator",
      "FormData",
      "File",
      "localStorage",
      "sessionStorage",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLFormElement",
      "Event",
      "Node",
      "Element",
    ] as const)
      vi.stubGlobal(key, dom.window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => setTimeout(run, 0));
    vi.stubGlobal("fetch", send);
    dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now });
    send.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.body.appendChild(document.createElement("div")));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  const mount = async (node: Parameters<Root["render"]>[0]) => {
    await act(async () => root.render(node));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  };
  const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const button = (text: string) =>
    [...document.querySelectorAll("button")].find((node) => node.textContent === text);
  const submit = (form = document.querySelector("form")!) =>
    act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  const fillIdentity = () => {
    field("studentId").value = "S-01";
    field("name").value = "Synthetic Student";
  };
  const fillExcuse = () => {
    fillIdentity();
    field("sessionIds").checked = true;
    field("reason").value = "Synthetic reason for missing the session.";
  };

  it("only offers print for the current pass once a QR image exists", async () => {
    const pass = {
      token: "FTE1:" + "x".repeat(43),
      registrationId: "reg",
      student: receipt.student,
    };
    const canvas = dom.window.HTMLCanvasElement.prototype;
    const context = { fillRect: vi.fn() } as unknown as CanvasRenderingContext2D;
    vi.spyOn(canvas, "getContext").mockReturnValue(context);
    vi.spyOn(canvas, "toDataURL")
      .mockReturnValueOnce("data:image/png;base64,AA==")
      .mockReturnValue("data:,");
    await mount(createElement(PassCard, { receipt: pass }));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(button("Print")?.disabled).toBe(false);
    expect(document.querySelector("a[download]")).not.toBeNull();
    await mount(createElement(PassCard, { receipt: { ...pass, token: "FTE1:" + "y".repeat(43) } }));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(button("Print")?.disabled).toBe(true);
    expect(document.querySelector("a[download]")).toBeNull();
    expect(document.querySelector("canvas")?.hidden).toBe(true);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("physical school ID");
  });

  it("does not offer PIN entry through a direct link when self check-in is disabled", async () => {
    await mount(
      createElement(StudentCheckIn, {
        event: { ...event, selfCheckIn: false },
        initialTime: now,
        requestedMode: "pin",
      }),
    );
    expect(field("pin")).toBeNull();
    expect(document.body.textContent).toContain("attendance desk");
  });

  it("reopens a saved pass and status link after every submission window closes", async () => {
    localStorage.setItem(
      "fte-event-pass:synthetic",
      JSON.stringify({
        registrationId: "reg",
        token: "FTE1:" + "x".repeat(43),
        student: receipt.student,
      }),
    );
    const past = { ...event, status: "closed" as const, excuseDeadline: opensAt };
    await mount(
      createElement(StudentCheckIn, {
        event: past,
        initialTime: now,
        requestedMode: "registration",
      }),
    );
    expect(button("Check my attendance")).toBeDefined();
    expect(document.querySelector('a[href="/attend/synthetic/excuse/status"]')).not.toBeNull();
    expect(document.querySelector("form")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects a malformed registration without saving it or losing the recovery key", async () => {
    await mount(createElement(StudentCheckIn, { event, initialTime: now }));
    fillIdentity();
    send.mockResolvedValueOnce(Response.json({ student: receipt.student }));
    await submit();
    expect(localStorage.getItem("fte-event-pass:synthetic")).toBeNull();
    expect(localStorage.getItem("fte-event-pass:synthetic:device")).toHaveLength(43);
    expect(field("studentId").value).toBe("S-01");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("same browser");
  });

  it("never confirms an incomplete PIN response and preserves a duplicate's original time", async () => {
    await mount(createElement(PinCheckIn, { event, now }));
    fillIdentity();
    send.mockResolvedValueOnce(Response.json({ duplicate: false }));
    await submit();
    expect(document.body.textContent).not.toContain("Attendance recorded");
    expect(field("studentId").value).toBe("S-01");
    send.mockResolvedValueOnce(
      Response.json({ duplicate: true, checkedAt: opensAt, studentId: "••••01" }),
    );
    await submit();
    expect(document.body.textContent).toContain("already recorded for Morning");
    expect(document.body.textContent).toContain("7:00");
    expect(document.body.textContent).not.toContain("S-01");
  });

  it("keeps the last valid attendance snapshot on a malformed refresh", async () => {
    await mount(createElement(MyAttendance, { code: event.code, token: "synthetic" }));
    send.mockResolvedValueOnce(
      Response.json({
        sessions: [{ ...session, state: "recorded", checkedAt: opensAt }],
        checkedAt: opensAt,
      }),
    );
    await act(async () => button("Check my attendance")!.click());
    expect(document.body.textContent).toContain("1 of 1 session recorded");
    send.mockResolvedValueOnce(Response.json({ sessions: [], checkedAt: closesAt }));
    await act(async () => button("Check my attendance")!.click());
    expect(document.querySelector("ul[data-stale]")?.textContent).toContain("Morning");
    expect(document.body.textContent).toContain("7:00");
  });

  it("times out a stalled check and ignores it after retry or pass replacement", async () => {
    await mount(createElement(MyAttendance, { code: event.code, token: "first" }));
    const pending = Promise.withResolvers<Response>();
    send.mockReturnValueOnce(pending.promise);
    await act(async () => button("Check my attendance")!.click());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(send.mock.calls[0]![1]?.signal?.aborted).toBe(true);
    expect(button("Check my attendance")?.disabled).toBe(false);
    send.mockResolvedValueOnce(
      Response.json({
        sessions: [{ ...session, state: "not-scanned" }],
        checkedAt: opensAt,
      }),
    );
    await act(async () => button("Check my attendance")!.click());
    await act(async () => pending.resolve(Response.json({}, { status: 400 })));
    expect(document.body.textContent).toContain("Not scanned yet");
    send.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => button("Check my attendance")!.click());
    await act(async () => button("Cancel check")!.click());
    expect(send.mock.calls[2]![1]?.signal?.aborted).toBe(true);
    expect(document.querySelector("ul[data-stale]")?.textContent).toContain("Morning");
    expect(document.activeElement?.textContent).toContain("Check cancelled");
    send.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => button("Check my attendance")!.click());
    await mount(createElement(MyAttendance, { code: event.code, token: "second" }));
    expect(send.mock.calls[3]![1]?.signal?.aborted).toBe(true);
    expect(document.body.textContent).not.toContain("Morning");
    expect(button("Check my attendance")?.disabled).toBe(false);
  });

  it("checks for a tab key before allowing submit and focuses recovery after a lost 201", async () => {
    const view = createElement(StudentCheckIn, {
      event,
      initialTime: now,
      requestedMode: "excuse",
    });
    await mount(view);
    expect(document.activeElement?.textContent).toBe("Submit an excuse");
    fillExcuse();
    const response = Promise.withResolvers<Response>();
    send.mockReturnValueOnce(response.promise);
    await submit();
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(send.mock.calls[0]![1]?.body));
    expect(JSON.stringify(sessionStorage)).toContain(sent.attempt);
    await act(async () => response.reject(new TypeError("Lost 201")));
    expect(document.activeElement?.id).toBe("ea-excuse-recovery-error");
    await mount(null);
    act(() => root.render(view));
    // During restoration even a programmatic submit must not replace the proof.
    expect(button("Submit excuse")?.disabled).toBe(true);
    fillExcuse();
    await submit(document.querySelector<HTMLFormElement>('form[aria-label="Submit excuse"]')!);
    expect(send).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const recovery = field("recoveryId").form!;
    const heading = recovery.querySelector("h2")!;
    expect(document.activeElement).toBe(heading);
    expect(heading.textContent).toBe("Check your original attempt");
    expect(heading.hasAttribute("data-ea-heading")).toBe(true);
    expect(field("recoveryId").value).toBe("");
    expect(button("Submit excuse")?.disabled).toBe(true);
    field("recoveryId").value = "bad id";
    await submit(recovery);
    expect(document.activeElement?.id).toBe("ea-excuse-recovery-error");
    expect(send).toHaveBeenCalledTimes(1);
    field("recoveryId").value = "S-01";
    send.mockResolvedValueOnce(Response.json(receipt));
    await submit(recovery);
    expect(send).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(send.mock.calls[1]![1]?.body))).toMatchObject({
      action: "status",
      reference: "FTEATTEMPT1:" + sent.attempt,
    });
    expect(document.activeElement?.textContent).toBe("Excuse code recovered");
    expect(sessionStorage.length).toBe(0);
  });

  it.each([false, true])(
    "restores an active key before the closed heading (standalone %s)",
    async (standalone) => {
      const closed = { ...event, status: "closed" as const, excuseDeadline: opensAt };
      sessionStorage.setItem(
        "fte-excuse-attempt:synthetic",
        JSON.stringify({ proof: "a".repeat(43), expires: now + 1000 }),
      );
      await mount(
        createElement(StudentCheckIn, {
          event: closed,
          initialTime: now,
          requestedMode: "excuse",
          focusOnLoad: !standalone,
        }),
      );
      expect(document.activeElement?.textContent).toBe("Check your original attempt");
      expect(button("Submit excuse")).toBeUndefined();
      await act(async () => button("Forget the recovery key in this tab")!.click());
      expect(document.activeElement?.textContent).toBe("Excuse submissions are closed");
      expect(sessionStorage.length).toBe(0);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it("reopens the original default excuse task after the deadline without overriding an explicit pass link", async () => {
    const closed = { ...event, status: "closed" as const, excuseDeadline: opensAt };
    sessionStorage.setItem(
      "fte-excuse-attempt:synthetic",
      JSON.stringify({ proof: "a".repeat(43), expires: now + 1000 }),
    );
    await mount(
      createElement(StudentCheckIn, {
        event: closed,
        initialTime: now,
        requestedMode: "registration",
      }),
    );
    expect(field("recoveryId")).toBeNull();
    await mount(null);
    await mount(createElement(StudentCheckIn, { event: closed, initialTime: now }));
    expect(document.activeElement?.textContent).toBe("Check your original attempt");
    expect(button("Submit excuse")).toBeUndefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1001);
    });
    expect(document.activeElement?.textContent).toContain("recovery window ended");
    expect(field("recoveryId")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("does not move focus out of a field when the tab check completes late", async () => {
    sessionStorage.setItem(
      "fte-excuse-attempt:synthetic",
      JSON.stringify({ proof: "a".repeat(43), expires: now + 1000 }),
    );
    act(() =>
      root.render(
        createElement(StudentCheckIn, { event, initialTime: now, requestedMode: "excuse" }),
      ),
    );
    field("studentId").focus();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(document.activeElement).toBe(field("studentId"));
    expect(button("Submit excuse")?.disabled).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it("leaves standalone entry alone when the stored proof has expired", async () => {
    sessionStorage.setItem(
      "fte-excuse-attempt:synthetic",
      JSON.stringify({ proof: "a".repeat(43), expires: now }),
    );
    await mount(
      createElement(StudentCheckIn, {
        event,
        initialTime: now,
        requestedMode: "excuse",
        focusOnLoad: false,
      }),
    );
    expect(field("recoveryId")).toBeNull();
    expect(document.activeElement).toBe(document.body);
    expect(button("Submit excuse")?.disabled).toBe(false);
    expect(sessionStorage.length).toBe(0);
  });

  it("recovers a lost reply by checking the same private attempt after reload and expiry", async () => {
    await mount(createElement(StudentExcuse, { event, deadline: closesAt, closed: false }));
    fillExcuse();
    send.mockRejectedValueOnce(new TypeError("Lost reply"));
    await submit();
    const sent = JSON.parse(String(send.mock.calls[0]![1]?.body));
    expect(sent.attempt).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(sessionStorage)).not.toMatch(/S-01|Synthetic|FTEEX1:/);
    await mount(null);
    await mount(createElement(StudentExcuse, { event, deadline: closesAt, closed: true }));
    expect(field("recoveryId").value).toBe("");
    expect(button("Submit excuse")).toBeUndefined();
    field("recoveryId").value = "S-01";
    send.mockResolvedValueOnce(Response.json({ ...receipt, status: "Approved" }));
    await submit(field("recoveryId").form!);
    expect(JSON.parse(String(send.mock.calls[1]![1]?.body))).toEqual({
      action: "status",
      reference: "FTEATTEMPT1:" + sent.attempt,
      studentId: "S-01",
      website: "",
    });
    expect(document.querySelector("output")?.textContent).toBe(reference);
    expect(document.body.textContent).not.toContain("Awaiting review");
    expect(sessionStorage.length).toBe(0);
  });

  it("expires the tab's recovery proof and never submits again on a failed lookup", async () => {
    await mount(createElement(StudentExcuse, { event, deadline: closesAt, closed: false }));
    fillExcuse();
    send.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await submit();
    expect(button("Submit excuse")?.disabled).toBe(true);
    field("recoveryId").value = "S-02";
    send.mockResolvedValueOnce(Response.json(receipt));
    await submit(field("recoveryId").form!);
    expect(document.querySelector("output")).toBeNull();
    expect(button("Submit excuse")?.disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300_001);
    });
    expect(sessionStorage.length).toBe(0);
    expect(field("recoveryId")).toBeNull();
    expect(document.body.textContent).toContain("recovery window ended");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("keeps an in-memory check available when tab storage is blocked", async () => {
    await mount(createElement(StudentExcuse, { event, deadline: closesAt, closed: false }));
    vi.spyOn(dom.window.Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Blocked");
    });
    fillExcuse();
    send.mockRejectedValueOnce(new TypeError("Lost reply"));
    await submit();
    field("recoveryId").value = "S-01";
    send.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("Aborted")));
        }),
    );
    await submit(field("recoveryId").form!);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(document.body.textContent).toContain("check timed out");
    expect(button("Recover excuse code")?.disabled).toBe(false);
    await act(async () => button("Forget the recovery key in this tab")!.click());
    expect(field("recoveryId")).toBeNull();
    expect(button("Submit excuse")?.disabled).toBe(false);
    expect(document.activeElement?.textContent).toBe("Submit an excuse");
    expect(field("reason").value).toContain("Synthetic reason");
  });

  it.each([
    {},
    { ...receipt, reference: "incorrect" },
    { ...receipt, sessionIds: ["another"] },
    { ...receipt, student: {} },
  ])("keeps an unconfirmed excuse editable and never invents a code %#", async (reply) => {
    await mount(createElement(StudentExcuse, { event, deadline: closesAt, closed: false }));
    fillExcuse();
    send.mockResolvedValueOnce(Response.json(reply, { status: 201 }));
    await submit();
    expect(document.querySelector("output")).toBeNull();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("before sending");
    expect(field("reason").value).toContain("Synthetic reason");
  });

  it("keeps a receipt when the default excuse flow expires during upload", async () => {
    const closedEvent = { ...event, status: "closed" as const, excuseDeadline: closesAt };
    await mount(createElement(StudentCheckIn, { event: closedEvent, initialTime: now }));
    fillExcuse();
    const pending = Promise.withResolvers<Response>();
    send.mockReturnValueOnce(pending.promise);
    await submit();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_001);
    });
    await act(async () => pending.resolve(Response.json(receipt, { status: 201 })));
    expect(document.querySelector("output")?.textContent).toBe(reference);
    expect(document.activeElement?.textContent).toBe("Excuse submitted");
  });

  it("refuses mismatched decisions and clears sensitive details on a shared device", async () => {
    await mount(createElement(ExcuseStatusLookup, { event }));
    field("reference").value = reference;
    field("studentId").value = "S-01";
    send.mockResolvedValueOnce(
      Response.json({ ...receipt, reference: "unrelated", status: "Approved" }),
    );
    await submit();
    expect(document.body.textContent).not.toContain("Excuse approved");
    expect(field("studentId").value).toBe("S-01");
    send.mockResolvedValueOnce(Response.json({ ...receipt, status: "Rejected" }));
    await submit();
    expect(document.body.textContent).not.toContain("You can appeal once");
    await act(async () => button("Clear details")!.click());
    expect(field("reference").value).toBe("");
    expect(document.activeElement).toBe(field("reference"));
    expect(document.body.textContent).not.toContain(reference);
  });

  it("drops a closed selection and its PIN without submitting to the next session", async () => {
    const next = {
      ...session,
      id: "next",
      title: "Next",
      opensAt: closesAt,
      closesAt: "2026-12-24T02:00:00Z",
    };
    const two = { ...event, sessions: [session, next] };
    await mount(createElement(PinCheckIn, { event: two, now }));
    fillIdentity();
    field("pin").value = "123456";
    expect(field("sessionId").value).toBe(session.id);
    await mount(createElement(PinCheckIn, { event: two, now: Date.parse(closesAt) }));
    expect(field("sessionId").value).toBe("");
    expect(field("pin").value).toBe("");
    expect(field("studentId").value).toBe("S-01");
    await submit();
    expect(send).not.toHaveBeenCalled();
  });

  it("protects a newer lookup from an older response with a private reason", async () => {
    await mount(createElement(ExcuseStatusLookup, { event }));
    field("reference").value = reference;
    field("studentId").value = "S-01";
    const pending = Promise.withResolvers<Response>();
    send.mockReturnValueOnce(pending.promise);
    await submit();
    field("studentId").focus();
    field("studentId").value = "S-02";
    await act(async () => {
      field("studentId").dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      pending.resolve(
        Response.json({
          ...receipt,
          status: "Rejected",
          canAppeal: true,
          decisions: [{ reason: "Private note", at: opensAt, final: false }],
        }),
      ),
    );
    expect(document.activeElement).toBe(field("studentId"));
    expect(field("studentId").value).toBe("S-02");
    expect(document.body.textContent).not.toContain("Private note");
    expect(document.body.textContent).not.toContain(reference);
    expect(button("Appeal this decision")).toBeUndefined();
  });

  it("keeps a private appeal after a bad acknowledgement and clears it on request", async () => {
    await mount(createElement(ExcuseStatusLookup, { event }));
    field("reference").value = reference;
    field("studentId").value = "S-01";
    const rejected = { ...receipt, status: "Rejected", canAppeal: true };
    send.mockResolvedValueOnce(Response.json(rejected));
    await submit();
    await act(async () => button("Appeal this decision")!.click());
    const statement = field("statement");
    const draft = "Synthetic evidence for reconsideration.";
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(statement), "value")!.set!.call(
        statement,
        draft,
      );
      statement.dispatchEvent(new Event("input", { bubbles: true }));
    });
    send.mockResolvedValueOnce(Response.json(rejected));
    await submit(statement.closest("form")!);
    expect(document.body.textContent).toContain("couldn't confirm your appeal");
    expect(field("statement").value).toBe(draft);
    await act(async () => button("Clear details")!.click());
    expect(field("statement")).toBeNull();
    expect(field("reference").value).toBe("");
    expect(document.body.textContent).not.toContain(draft);
  });

  it("reuses the saved key on retry, stores only the masked pass and removes it on request", async () => {
    await mount(createElement(StudentCheckIn, { event, initialTime: now }));
    fillIdentity();
    send.mockRejectedValueOnce(new Error("offline"));
    await submit();
    const key = "fte-event-pass:synthetic";
    const proof = localStorage.getItem(key + ":device");
    expect(document.body.textContent).toContain("We couldn't reach the server.");
    const pass = {
      registrationId: "synthetic",
      token: "FTE1:" + "x".repeat(43),
      student: receipt.student,
    };
    send.mockResolvedValueOnce(Response.json({ ...pass, internal: "ignored" }));
    await submit();
    expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body)).credential).toBe(proof);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(pass);
    expect(document.activeElement?.textContent).toBe("Your event pass");
    window.confirm = () => true;
    await act(async () => button("Remove saved pass from this browser")!.click());
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(key + ":device")).toBeNull();
    expect(document.body.textContent).not.toContain("Your event pass");
  });

  it("lets the student remove an invalid attachment without clearing the reason", async () => {
    await mount(createElement(StudentExcuse, { event, deadline: closesAt, closed: false }));
    fillExcuse();
    const input = field("attachment");
    Object.defineProperty(input, "files", {
      value: [new File(["text"], "file.txt", { type: "text/plain" })],
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    await act(async () => button("Remove file")!.click());
    expect(document.activeElement).toBe(input);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(field("reason").value).toContain("Synthetic reason");
  });
});
