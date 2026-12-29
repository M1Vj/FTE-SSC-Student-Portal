import { act, createElement, type ReactNode, type Ref } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptEmailCard } from "@/components/admin/payments/receipt-email";

type Submission = Parameters<typeof ReceiptEmailCard>[0]["submission"];
type FakeFetch = (input: string, options?: RequestInit) => Promise<Response>;

vi.mock("@/components/admin/ui", () => ({
  Button: (props: {
    children: ReactNode;
    loading?: boolean;
    disabled?: boolean;
    onClick?: () => void;
    "aria-disabled"?: boolean;
    ref?: Ref<HTMLButtonElement>;
  }) =>
    createElement(
      "button",
      {
        disabled: props.disabled || props.loading,
        onClick: props.onClick,
        "aria-disabled": props["aria-disabled"],
        ref: props.ref,
      },
      props.children,
    ),
  ButtonLink: ({ children, href }: { children: ReactNode; href: string }) =>
    createElement("a", { href }, children),
  Card: ({ children }: { children: ReactNode }) => createElement("section", null, children),
  StatusChip: ({ children }: { children: ReactNode }) => createElement("span", null, children),
  usePageTitle: () => undefined,
}));

const domModule = process.env.FTE_JSDOM_MODULE;
const first: Submission = {
  id: "fixture-01",
  version: 1,
  paymentStatus: "verified",
  receiptEmailConsent: true,
  identity: { email: "fictional@example.invalid" } as Submission["identity"],
};
const delivery = {
  status: "sent",
  reason: "Fictional provider accepted the receipt",
  at: "2026-12-08T00:00:00Z",
  attempt: "attempt-1",
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe.skipIf(!domModule)("receipt email status with a mounted fictional card", () => {
  let window: Window & typeof globalThis & { close(): void };
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn<FakeFetch>>;

  const actions = () => Array.from(container.querySelectorAll("button"), (b) => b.textContent);
  const buttonByText = (label: string) =>
    Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label);
  const mount = (submission = first, reloadNonce?: number) =>
    act(async () => root.render(createElement(ReceiptEmailCard, { submission, reloadNonce })));
  const click = (label?: string) =>
    act(async () => {
      const target = label ? buttonByText(label) : container.querySelector("button");
      target!.click();
    });
  const methods = () => fetchMock.mock.calls.map(([, options]) => options?.method ?? "GET");

  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ domModule!);
    window = new JSDOM("<!doctype html><body></body>", { url: "https://fake.invalid" }).window;
    for (const key of ["window", "document", "HTMLElement"] as const)
      vi.stubGlobal(key, key === "window" ? window : window[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    fetchMock = vi.fn<FakeFetch>().mockRejectedValue(new Error("Unplanned fake request"));
    vi.stubGlobal("fetch", fetchMock);
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    window.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("rechecks a failed read without sending and keeps keyboard focus", async () => {
    const nextRead = deferred<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    fetchMock.mockReturnValueOnce(nextRead.promise);
    await mount();
    expect(actions()).toEqual(["Check email status again"]);
    const button = container.querySelector("button")!;
    button.focus();
    await click();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await click();
    await act(async () => nextRead.resolve(Response.json({ delivery, emailSetup: "ready" })));
    expect(actions()).toEqual(["Resend receipt"]);
    expect(document.activeElement?.textContent).toContain("Sent to");
    expect(methods()).toEqual(["GET", "GET"]);
  });

  it.each([
    {},
    { emailSetup: "ready" },
    { emailSetup: "ready", delivery: { status: "sent" } },
    { emailSetup: "ready", delivery: { ...delivery, attempt: undefined } },
    { emailSetup: "ready", delivery: { ...delivery, attempt: "" } },
    { emailSetup: "ready", delivery: { ...delivery, status: ["sent"] } },
    { emailSetup: "ready", delivery: { ...delivery, status: "sending", unconfirmed: "yes" } },
  ])("does not assume invalid status payload %j means no receipt", async (payload) => {
    fetchMock.mockResolvedValueOnce(Response.json(payload));
    await mount();
    expect(container.textContent).toContain("Email status unavailable");
    expect(actions()).toEqual(["Check email status again"]);
  });

  it.each([
    { delivery: null, label: "Send receipt now" },
    { delivery: { ...delivery, status: "failed" }, label: "Retry sending" },
  ])("retains the confirmed action $label", async ({ delivery: observed, label }) => {
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: observed, emailSetup: "ready" }));
    await mount();
    expect(actions()).toEqual([label]);
  });

  it("preserves sent history but does not offer a new send when setup is off", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "off" }));
    await mount();
    expect(container.textContent).toContain("Sent to");
    expect(container.querySelector("a")?.textContent).toContain("Open email settings");
    expect(actions()).toEqual([]);
    expect(methods()).toEqual(["GET"]);
  });

  it("does not retry sending when a lost response is followed by an unconfirmed status", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockRejectedValueOnce(new Error("Fictional response loss"));
    fetchMock.mockResolvedValueOnce(
      Response.json({ delivery: { ...delivery, status: "sending" }, emailSetup: "off" }),
    );
    await mount();
    await click();
    expect(actions()).toEqual(["Check email status again"]);
    await click();
    expect(container.textContent).toContain("Unconfirmed");
    expect(container.textContent).not.toContain("no receipt was sent");
    expect(actions()).toEqual(["Check email status"]);
    expect(methods()).toEqual(["GET", "POST", "GET"]);
  });

  it("does not mistake a malformed send reply for confirmed delivery", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: { ...delivery, status: ["sent"] } }));
    await mount();
    await click();
    expect(actions()).toEqual(["Check email status again"]);
    expect(methods()).toEqual(["GET", "POST"]);
  });

  it("moves keyboard focus to the safe retry if the send action disappears", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockRejectedValueOnce(new Error("Fictional response loss"));
    await mount();
    container.querySelector("button")!.focus();
    await click();
    expect(document.activeElement?.textContent).toBe("Check email status again");
  });

  it.each([false, true])(
    "announces an unconfirmed send and respects outside focus (%s)",
    async (movedFocus) => {
      const reply = deferred<Response>();
      fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
      fetchMock.mockReturnValueOnce(reply.promise);
      await mount();
      container.querySelector("button")!.focus();
      await click();
      const outside = document.body.appendChild(document.createElement("button"));
      try {
        if (movedFocus) outside.focus();
        await act(async () =>
          reply.resolve(Response.json({ delivery: { ...delivery, status: "sending" } })),
        );
        expect(actions()).toEqual(["Check email status"]);
        expect(container.textContent).toContain("Unconfirmed");
        const status = container.querySelector('[role="status"]');
        expect(status?.textContent).toContain("may already have been sent");
        expect(status?.getAttribute("aria-atomic")).toBe("true");
        if (movedFocus) expect(document.activeElement).toBe(outside);
        else expect(document.activeElement).toBe(status);
      } finally {
        outside.remove();
      }
    },
  );

  it("waits for a pending send before rechecking when the same student reopens", async () => {
    const oldWrite = deferred<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockReturnValueOnce(oldWrite.promise);
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "ready" }));
    await mount();
    await click();
    await mount({ ...first, id: "fixture-02", paymentStatus: "pending" });
    await mount();
    expect(container.textContent).toContain("Checking email status");
    expect(actions()).toEqual([]);
    expect(methods()).toEqual(["GET", "POST", "GET"]);
    await act(async () => oldWrite.resolve(Response.json({ delivery })));
    expect(actions()).toEqual(["Resend receipt"]);
    expect(methods()).toEqual(["GET", "POST", "GET", "GET"]);
  });

  it("ignores a late send response after another record loads", async () => {
    const oldPost = deferred<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockReturnValueOnce(oldPost.promise);
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    await mount();
    await click();
    await mount({ ...first, id: "fixture-02", paymentStatus: "pending" });
    expect(container.textContent).toContain("Sends on verify");
    await act(async () => oldPost.resolve(Response.json({ delivery })));
    expect(container.textContent).toContain("Sends on verify");
    expect(container.textContent).not.toContain("Sent to");
    expect(methods()).toEqual(["GET", "POST", "GET"]);
  });

  it("aborts a previous record's status read and ignores its late result", async () => {
    const oldRead = deferred<Response>();
    fetchMock.mockReturnValueOnce(oldRead.promise);
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    await mount();
    await mount({ ...first, id: "fixture-02" });
    await act(async () => oldRead.resolve(Response.json({ delivery: null, emailSetup: "ready" })));
    expect(actions()).toEqual(["Check email status again"]);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });

  it("Given a stranded claim, expiry cannot send or unlock retry without a fresh GET", async () => {
    vi.useFakeTimers();
    const pending = { ...delivery, status: "sending", at: new Date().toISOString() };
    for (let i = 0; i < 3; i++)
      fetchMock.mockResolvedValueOnce(Response.json({ delivery: pending, emailSetup: "ready" }));
    const reply = deferred<Response>();
    fetchMock.mockReturnValueOnce(reply.promise);
    await mount();
    expect(container.textContent).toContain("Sending…");
    expect(actions()).toEqual(["Check email status"]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_999);
    });
    await click("Check email status");
    expect(actions()).toEqual(["Check email status"]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(container.textContent).toContain("Unconfirmed");
    expect(container.textContent).not.toContain("mail server reply was lost");
    expect(actions()).toEqual(["Check email status"]);
    buttonByText("Check email status")!.focus();
    await click("Check email status");
    expect(document.activeElement).toBe(container.querySelector('[role="status"]'));
    await click("Send another copy");
    expect(container.textContent).toContain("may email the student twice");
    expect(methods()).toEqual(["GET", "GET", "GET"]);
    const confirm = buttonByText("Send another copy anyway")!;
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    expect(methods()).toEqual(["GET", "GET", "GET", "POST"]);
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      action: "resend_receipt_checked",
      submissionId: first.id,
      expectedStatus: "sending",
      expectedAttempt: pending.attempt,
      expectedUnconfirmed: false,
    });
    await act(async () => reply.resolve(Response.json({ delivery })));
    expect(container.textContent).toContain("Sent to");
  });

  it("Given a hung POST, bound the wait, ignore late replies and recover through GET only", async () => {
    vi.useFakeTimers();
    const reply = deferred<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockReturnValueOnce(reply.promise);
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "ready" }));
    await mount();
    await click("Send receipt now");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    expect(actions()).toEqual(["Check email status again"]);
    await click("Check email status again");
    await act(async () =>
      reply.resolve(Response.json({ delivery: { ...delivery, status: "failed" } })),
    );
    expect(container.textContent).toContain("Sent to");
    expect(methods()).toEqual(["GET", "POST", "GET"]);
  });

  it("Given a stalled status body, allow another GET and ignore the late body", async () => {
    vi.useFakeTimers();
    const body = deferred<unknown>();
    const response = Response.json({});
    vi.spyOn(response, "json").mockReturnValueOnce(body.promise);
    fetchMock.mockResolvedValueOnce(response);
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "ready" }));
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(actions()).toEqual(["Check email status again"]);
    await click();
    await act(async () => body.resolve({ delivery: null, emailSetup: "ready" }));
    expect(actions()).toEqual(["Resend receipt"]);
    expect(methods()).toEqual(["GET", "GET"]);
  });

  it("Given an interrupted POST and a missing record after Sending, preserve the warning", async () => {
    const pending = { ...delivery, status: "sending", at: new Date().toISOString() };
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockRejectedValueOnce(new Error("Interrupted"));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: pending, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    await mount();
    await click("Send receipt now");
    await click("Check email status again");
    expect(actions()).toEqual(["Check email status"]);
    await click("Check email status");
    expect(container.textContent).toContain("may already have been sent");
    await click("Send another copy");
    expect(document.activeElement?.textContent).toContain("may email the student twice");
    await click("Cancel");
    expect(document.activeElement).toBe(buttonByText("Check email status"));
    expect(methods()).toEqual(["GET", "POST", "GET", "GET"]);
    expect(actions()).not.toContain("Send receipt now");
  });

  it("refreshes a Sending card on reloadNonce change with GET only (#451)", async () => {
    const pending = { ...delivery, status: "sending", at: new Date().toISOString() };
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: pending, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: pending, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "ready" }));

    await mount(first, 0);
    expect(container.textContent).toContain("Sending…");
    expect(actions()).toEqual(["Check email status"]);

    // Reload while still Sending: one GET, still Sending, no send/retry controls.
    await mount(first, 1);
    expect(container.textContent).toContain("Sending…");
    expect(actions()).toEqual(["Check email status"]);

    // Reload when delivery GET fails: one GET, unavailable state, no send/retry controls.
    await mount(first, 2);
    expect(container.textContent).toContain("Email status unavailable");
    expect(actions()).toEqual(["Check email status again"]);

    // Reload after delivery settles to Sent with identical submission version/status.
    await mount(first, 3);
    expect(container.textContent).toContain("Sent to");
    expect(actions()).toEqual(["Resend receipt"]);
    expect(methods()).toEqual(["GET", "GET", "GET", "GET"]);
  });

  it("does not trigger a reloadNonce read while a local send write is still in flight (#451)", async () => {
    const inFlightSend = deferred<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockReturnValueOnce(inFlightSend.promise);
    await mount(first, 0);
    await click("Send receipt now");

    // Parent reload fires while local POST is still unresolved -> must not issue GET or POST.
    await mount(first, 1);
    expect(methods()).toEqual(["GET", "POST"]);

    await act(async () => inFlightSend.resolve(Response.json({ delivery })));
    expect(container.textContent).toContain("Sent to");
    expect(methods()).toEqual(["GET", "POST"]);
  });

  it("renders lost-reply unconfirmed delivery with read-only recheck and warned separate resend (#462)", async () => {
    const unconfirmed = {
      status: "sending",
      unconfirmed: true,
      reason: "The mail server response was lost after sending.",
      at: "2026-12-08T00:00:00Z",
      attempt: "attempt-unconfirmed-1",
    };
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: unconfirmed, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: unconfirmed, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery }));

    await mount(first, 0);
    expect(container.textContent).toContain("Unconfirmed");
    expect(container.textContent).not.toContain("Not sent:");
    expect(actions()).toEqual(["Check email status"]);

    // Read-only recheck issues GET only.
    await click("Check email status");
    expect(methods()).toEqual(["GET", "GET"]);
    expect(container.textContent).toContain("Unconfirmed");

    // First click opens the explicit warning without issuing any POST.
    await click("Send another copy");
    expect(methods()).toEqual(["GET", "GET"]);
    expect(container.textContent).toContain("may already have been accepted");
    expect(actions()).toContain("Send another copy anyway");

    // Confirming the warned action issues the single checked POST with reviewed snapshot.
    await click("Send another copy anyway");
    expect(methods()).toEqual(["GET", "GET", "POST"]);
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      action: "resend_receipt_checked",
      submissionId: first.id,
      expectedStatus: "sending",
      expectedAttempt: "attempt-unconfirmed-1",
      expectedUnconfirmed: true,
    });
    expect(container.textContent).toContain("Sent to");
  });

  it("supersedes an in-flight GET when reloadNonce increments so stale responses cannot overwrite fresh status", async () => {
    const staleRead = deferred<Response>();
    fetchMock.mockReturnValueOnce(staleRead.promise);
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "ready" }));

    await mount(first, 0);
    expect(container.textContent).toContain("Checking email status");

    // Parent reload fires while the first GET is still pending -> must issue fresh GET and abort stale one.
    await mount(first, 1);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(container.textContent).toContain("Sent to");
    expect(actions()).toEqual(["Resend receipt"]);

    // Older pending GET resolves late with stale "sending" status -> fresh post-reload status wins.
    await act(async () =>
      staleRead.resolve(
        Response.json({ delivery: { ...delivery, status: "sending" }, emailSetup: "ready" }),
      ),
    );
    expect(container.textContent).toContain("Sent to");
    expect(container.textContent).not.toContain("Sending…");
    expect(actions()).toEqual(["Resend receipt"]);
    expect(methods()).toEqual(["GET", "GET"]);
  });

  it("explains the 1-minute protection window when a manual resend returns claimed: false with reason: cooldown", async () => {
    const unconfirmed = {
      status: "sending",
      unconfirmed: true,
      reason: "The mail server response was lost after sending.",
      at: "2026-12-08T00:00:00Z",
      attempt: "attempt-cooldown-1",
    };
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: unconfirmed, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: unconfirmed, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(
      Response.json({ delivery: unconfirmed, claimed: false, reason: "cooldown" }),
    );
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "ready" }));

    await mount(first, 0);
    await click("Check email status");
    await click("Send another copy");
    const confirmBtn = buttonByText("Send another copy anyway")!;
    confirmBtn.focus();
    await click("Send another copy anyway");

    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      action: "resend_receipt_checked",
      submissionId: first.id,
      expectedStatus: "sending",
      expectedAttempt: "attempt-cooldown-1",
      expectedUnconfirmed: true,
    });
    const status = container.querySelector('[role="status"]');
    expect(status?.textContent).toContain("Unconfirmed");
    expect(status?.textContent).toContain(
      "A receipt send is still within its 1-minute protection window. Wait a moment, then check email status before trying again.",
    );
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(document.activeElement).toBe(status);
    expect(actions()).toEqual(["Check email status"]);

    // Rechecking email status clears the cooldown notice when the fresh GET resolves.
    await click("Check email status");
    expect(container.textContent).toContain("Sent to");
    expect(container.textContent).not.toContain("1-minute protection window");
    expect(methods()).toEqual(["GET", "GET", "POST", "GET"]);
  });

  it("sends versioned resend_receipt_checked with reviewed snapshot for absence and pre-#462 rows (#449)", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, claimed: true }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(
      Response.json({
        delivery: { ...delivery, attempt: "attempt-2" },
        claimed: true,
      }),
    );

    await mount(first, 0);
    await click("Send receipt now");
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      action: "resend_receipt_checked",
      submissionId: first.id,
      expectedStatus: "none",
      expectedAttempt: null,
      expectedUnconfirmed: false,
    });

    expect(actions()).toEqual(["Check email status"]);
    await click("Check email status");
    expect(methods()).toEqual(["GET", "POST", "GET"]);
    // delivery fixture omits `unconfirmed` (pre-#462 row) and normalizes to false.
    await click("Resend receipt");
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      action: "resend_receipt_checked",
      submissionId: first.id,
      expectedStatus: "sent",
      expectedAttempt: "attempt-1",
      expectedUnconfirmed: false,
    });
    expect(container.textContent).toContain("Sent to");
  });

  it("handles HTTP 409 stale-status conflicts by refreshing status, showing alert, moving focus, and updating next snapshot (#449)", async () => {
    const failed = {
      status: "failed",
      reason: "SMTP refused",
      at: "2026-12-08T00:00:00Z",
      attempt: "attempt-failed-1",
    };
    const newerSent = {
      status: "sent",
      reason: "",
      at: "2026-12-08T00:02:00Z",
      attempt: "attempt-sent-2",
      unconfirmed: false,
    };
    const staleError =
      "Receipt email status changed. Review the current status before sending another copy.";
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: failed, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          error: staleError,
          delivery: newerSent,
          stale: true,
          claimed: false,
          reason: "stale",
        },
        { status: 409 },
      ),
    );
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: newerSent, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(
      Response.json({
        delivery: { ...newerSent, attempt: "attempt-sent-3" },
        claimed: true,
      }),
    );

    await mount(first, 0);
    const retryBtn = buttonByText("Retry sending")!;
    retryBtn.focus();
    await click("Retry sending");

    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      action: "resend_receipt_checked",
      submissionId: first.id,
      expectedStatus: "failed",
      expectedAttempt: "attempt-failed-1",
      expectedUnconfirmed: false,
    });
    const status = container.querySelector('[role="status"]');
    const alert = container.querySelector('[role="alert"]');
    expect(status?.textContent).toContain("Sent to");
    expect(alert?.textContent).toContain(staleError);
    expect(document.activeElement).toBe(status);
    expect(actions()).toEqual(["Check email status"]);
    await click("Check email status");
    await click("Resend receipt");
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      action: "resend_receipt_checked",
      submissionId: first.id,
      expectedStatus: "sent",
      expectedAttempt: "attempt-sent-2",
      expectedUnconfirmed: false,
    });
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("handles HTTP 409 with delivery: null and fails closed on malformed 409 payloads (#449)", async () => {
    const failed = {
      status: "failed",
      reason: "SMTP refused",
      at: "2026-12-08T00:00:00Z",
      attempt: "attempt-failed-1",
    };
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: failed, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          error: "",
          delivery: null,
          stale: true,
          claimed: false,
          reason: "stale",
        },
        { status: 409 },
      ),
    );
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: null, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "malformed", delivery: null }, { status: 409 }),
    );

    await mount(first, 0);
    await click("Retry sending");
    expect(container.textContent).toContain("No receipt has been sent");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Receipt email status changed. Review the current status before sending another copy.",
    );
    expect(actions()).toEqual(["Check email status"]);
    await click("Check email status");
    expect(actions()).toEqual(["Send receipt now"]);

    // Malformed 409 missing stale/claimed/reason contract fails closed to unknown.
    await click("Send receipt now");
    expect(container.textContent).toContain("Email status unavailable");
    expect(actions()).toEqual(["Check email status again"]);
  });

  it("keeps Check email status busy when reloadNonce aborts an in-flight known_recheck until the superseding reload settles", async () => {
    const unconfirmed = {
      status: "sending",
      unconfirmed: true,
      reason: "The mail server response was lost after sending.",
      at: "2026-12-08T00:00:00Z",
      attempt: "attempt-recheck-1",
    };
    const knownRecheck = deferred<Response>();
    const slowerReload = deferred<Response>();
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: unconfirmed, emailSetup: "ready" }));
    fetchMock.mockResolvedValueOnce(Response.json({ delivery: unconfirmed, emailSetup: "ready" }));
    fetchMock.mockReturnValueOnce(knownRecheck.promise);
    fetchMock.mockReturnValueOnce(slowerReload.promise);
    fetchMock.mockResolvedValueOnce(Response.json({ delivery, emailSetup: "ready" }));

    await mount(first, 0);
    await click("Check email status");
    expect(buttonByText("Check email status")?.disabled).toBe(false);
    expect(buttonByText("Send another copy")?.disabled).toBe(false);

    // Clicking "Check email status" starts known_recheck and disables both unconfirmed controls.
    await click("Check email status");
    expect(buttonByText("Check email status")?.disabled).toBe(true);
    expect(buttonByText("Send another copy")?.disabled).toBe(true);

    // Parent reload fires mid-flight -> aborts known_recheck and starts a slower reload GET.
    await mount(first, 1);
    expect(fetchMock.mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
    expect(methods()).toEqual(["GET", "GET", "GET", "GET"]);

    // Settling the aborted known_recheck must not clear recheckingKnown while reload is pending.
    await act(async () => knownRecheck.reject(new DOMException("Aborted", "AbortError")));
    expect(buttonByText("Check email status")?.disabled).toBe(true);
    expect(buttonByText("Send another copy")?.disabled).toBe(true);

    // Resolving the slower reload GET clears busy state cleanly and allows subsequent checks.
    await act(async () =>
      slowerReload.resolve(Response.json({ delivery: unconfirmed, emailSetup: "ready" })),
    );
    expect(buttonByText("Check email status")?.disabled).toBe(false);
    expect(buttonByText("Send another copy")?.disabled).toBe(false);

    await click("Check email status");
    expect(container.textContent).toContain("Sent to");
    expect(actions()).toEqual(["Resend receipt"]);
    expect(methods()).toEqual(["GET", "GET", "GET", "GET", "GET"]);
  });
});
