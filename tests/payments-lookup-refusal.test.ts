import { act, createElement, type AnchorHTMLAttributes } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOOKUP_ORIGIN_REFUSAL,
  LOOKUP_RATE_LIMIT,
  classifyLookupHttpFailure,
} from "@/components/payments/lookup-error";

// Run with an existing JSDOM installation via unitTestEnvironment (scripts/run-unit-tests.mjs):
// FTE_JSDOM_MODULE=/absolute/path/to/jsdom/lib/api.js pnpm exec vitest run tests/payments-lookup-refusal.test.ts
const jsdomModule = process.env.FTE_JSDOM_MODULE;

function NavigationLink({
  href,
  className,
  children,
}: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) {
  return createElement("a", { href, className }, children);
}

vi.mock("next/link", () => ({ default: NavigationLink }));

const STATUS_NOT_FOUND =
  "We couldn't find that payment. Check the PAY code and student ID and try again.";
const STATUS_UNAVAILABLE = "Payment status is unavailable right now. Try again in a moment.";
const RECEIPT_NOT_FOUND =
  "We couldn't find a receipt for that code and student ID. Check both and try again.";
const RECEIPT_UNAVAILABLE = "The receipt is unavailable right now. Try again in a moment.";
const CONNECTION_ERROR = "We couldn't reach the server. Check your connection and try again.";
const CLEARANCE_GUIDANCE =
  "An officer has confirmed this payment. That does not confirm clearance.";

const verifiedSubmission = {
  reference: "PAY-AAAA-BBBB",
  payableTitle: "Synthetic Org Shirt",
  name: "S***",
  studentId: "2***",
  paymentStatus: "Verified",
  fulfilmentStatus: null,
  totalCents: 45000,
  paymentPlan: "full" as const,
  fullTotalCents: null,
  createdAt: "2026-10-01T08:00:00.000Z",
  verifyWithinDays: 2,
  councilContact: "council@example.invalid",
  reason: null,
};

const validReceipt = {
  reference: "PAY-AAAA-BBBB",
  payableTitle: "Synthetic Org Shirt",
  name: "S***",
  studentId: "2***",
  paymentStatus: "Verified",
  fulfilmentStatus: null,
  totalCents: 45000,
  paymentPlan: "full" as const,
  fullTotalCents: null,
  createdAt: "2026-10-01T08:00:00.000Z",
  verifyWithinDays: 2,
  councilContact: "council@example.invalid",
  lines: [{ label: "Contribution", quantity: 1, unitCents: 45000, totalCents: 45000 }],
  method: "GCash",
  verifiedAt: "2026-10-02T08:00:00.000Z",
  checkedAt: "2026-10-03T08:00:00.000Z",
  validity: "VALID",
  amountLabel: "Verified order value",
  amountNotice: "The saved order value is not an independently confirmed transferred amount.",
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("public payment lookup HTTP failure classification", () => {
  it("maps real HTTP 403 to fixed student-safe reload guidance without blaming IDs or leaking jargon", () => {
    for (const copy of [
      { unavailable: STATUS_UNAVAILABLE, notFound: STATUS_NOT_FOUND },
      { unavailable: RECEIPT_UNAVAILABLE, notFound: RECEIPT_NOT_FOUND },
    ]) {
      const failure = classifyLookupHttpFailure(403, copy);
      expect(failure).toEqual({ kind: "origin_refusal", message: LOOKUP_ORIGIN_REFUSAL });
      expect(failure.message).toMatch(/reload/i);
      expect(failure.message).not.toMatch(
        /403|origin|forbidden|csrf|not found|couldn't find|pay code|student id/i,
      );
    }
  });

  it("preserves 429, unavailable (5xx and incomplete 2xx), and generic 404/4xx classification", () => {
    const statusCopy = { unavailable: STATUS_UNAVAILABLE, notFound: STATUS_NOT_FOUND };
    const receiptCopy = { unavailable: RECEIPT_UNAVAILABLE, notFound: RECEIPT_NOT_FOUND };

    expect(classifyLookupHttpFailure(429, statusCopy)).toEqual({
      kind: "rate_limit",
      message: LOOKUP_RATE_LIMIT,
    });
    expect(classifyLookupHttpFailure(429, receiptCopy)).toEqual({
      kind: "rate_limit",
      message: LOOKUP_RATE_LIMIT,
    });
    for (const code of [500, 502, 503]) {
      expect(classifyLookupHttpFailure(code, statusCopy)).toEqual({
        kind: "unavailable",
        message: STATUS_UNAVAILABLE,
      });
      expect(classifyLookupHttpFailure(code, receiptCopy)).toEqual({
        kind: "unavailable",
        message: RECEIPT_UNAVAILABLE,
      });
    }
    expect(classifyLookupHttpFailure(200, statusCopy, { okMissingPayload: true })).toEqual({
      kind: "unavailable",
      message: STATUS_UNAVAILABLE,
    });
    expect(classifyLookupHttpFailure(200, receiptCopy, { okMissingPayload: true })).toEqual({
      kind: "unavailable",
      message: RECEIPT_UNAVAILABLE,
    });
    expect(classifyLookupHttpFailure(404, statusCopy)).toEqual({
      kind: "not_found",
      message: STATUS_NOT_FOUND,
    });
    expect(classifyLookupHttpFailure(404, receiptCopy)).toEqual({
      kind: "not_found",
      message: RECEIPT_NOT_FOUND,
    });
    expect(classifyLookupHttpFailure(400, statusCopy)).toEqual({
      kind: "not_found",
      message: STATUS_NOT_FOUND,
    });
    expect(classifyLookupHttpFailure(400, receiptCopy)).toEqual({
      kind: "not_found",
      message: RECEIPT_NOT_FOUND,
    });
  });
});

describe.skipIf(!jsdomModule)("mounted payment status and receipt 403 refusal", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let StatusLookup: typeof import("@/components/payments/status-lookup").StatusLookup;
  let ReceiptView: typeof import("@/components/payments/receipt-view").ReceiptView;
  let send: ReturnType<typeof vi.fn<typeof fetch>>;
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;

  function flushFrames() {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(0);
  }

  beforeAll(async () => {
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => typeof dom;
    };
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/pay/status",
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLFormElement",
      "HTMLInputElement",
      "HTMLButtonElement",
      "Element",
      "Node",
      "Event",
      "MouseEvent",
      "KeyboardEvent",
      "FormData",
      "sessionStorage",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("self", dom.window);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
    const requestFrame = (callback: FrameRequestCallback) => {
      const id = ++frameId;
      frames.set(id, callback);
      return id;
    };
    const cancelFrame = (id: number) => {
      frames.delete(id);
    };
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    vi.stubGlobal("cancelAnimationFrame", cancelFrame);
    dom.window.requestAnimationFrame = requestFrame;
    dom.window.cancelAnimationFrame = cancelFrame;

    // Import after DOM setup so React binds real form and input event handlers.
    ({ createRoot } = await import("react-dom/client"));
    ({ StatusLookup } = await import("@/components/payments/status-lookup"));
    ({ ReceiptView } = await import("@/components/payments/receipt-view"));
  });

  beforeEach(() => {
    vi.clearAllMocks();
    frames.clear();
    dom.window.sessionStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    send = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", send);
  });

  afterEach(async () => {
    frames.clear();
    if (root) await act(async () => root!.unmount());
    root = null;
    container.remove();
  });

  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  async function mountStatus() {
    root = createRoot(container);
    await act(async () => root!.render(createElement(StatusLookup)));
  }

  async function mountReceipt(reference = "PAY-AAAA-BBBB") {
    root = createRoot(container);
    await act(async () => root!.render(createElement(ReceiptView, { reference })));
  }

  async function typeInput(name: string, value: string) {
    const field = container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    expect(field).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(
        field,
        value,
      );
      field.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    return field;
  }

  async function submitForm(focusTarget?: HTMLElement | null) {
    const form = container.querySelector("form")!;
    expect(form).not.toBeNull();
    await act(async () => {
      focusTarget?.focus();
      form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
  }

  describe("StatusLookup", () => {
    it.each([
      {
        label: "standard server origin JSON refusal",
        response: () => jsonResponse(403, { error: "This request origin is not allowed." }),
      },
      {
        label: "raw text proxy 403 mentioning reference and student ID",
        response: () =>
          new Response("Forbidden origin for PAY-AAAA-BBBB and 2026-00001", {
            status: 403,
            headers: { "Content-Type": "text/plain" },
          }),
      },
    ])(
      "shows fixed student-safe reload guidance, focuses the recovery alert, and keeps fields neutral on real 403 ($label)",
      async ({ response }) => {
        await mountStatus();
        const reference = await typeInput("reference", "PAY-AAAA-BBBB");
        const studentId = await typeInput("studentId", "2026-00001");
        const submit = container.querySelector<HTMLButtonElement>("button.pay-button")!;

        send.mockResolvedValueOnce(response());
        await submitForm(submit);

        const alert = container.querySelector<HTMLElement>('#pay-lookup-error[role="alert"]')!;
        expect(alert).not.toBeNull();
        expect(alert.textContent).toBe(LOOKUP_ORIGIN_REFUSAL);
        expect(alert.textContent).not.toMatch(
          /not allowed|origin|403|not found|couldn't find|PAY-AAAA-BBBB|2026-00001/i,
        );
        expect(alert.tabIndex).toBe(-1);
        expect(document.activeElement).toBe(alert);
        expect(
          alert.compareDocumentPosition(submit) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeGreaterThan(0);

        expect(reference.value).toBe("PAY-AAAA-BBBB");
        expect(studentId.value).toBe("2026-00001");
        expect(reference.getAttribute("aria-invalid")).toBeNull();
        expect(studentId.getAttribute("aria-invalid")).toBeNull();
        expect(reference.getAttribute("aria-describedby")).toBe("pay-lookup-help");
        expect(studentId.getAttribute("aria-describedby")).toBeNull();
        expect(submit.disabled).toBe(false);
        expect(container.querySelector('section[aria-label="Payment status"]')).toBeNull();

        // Consecutive 403 after tabbing to Check status still moves focus back to the alert.
        send.mockResolvedValueOnce(response());
        await submitForm(submit);
        const repeatedAlert = container.querySelector<HTMLElement>(
          '#pay-lookup-error[role="alert"]',
        )!;
        expect(repeatedAlert.textContent).toBe(LOOKUP_ORIGIN_REFUSAL);
        expect(document.activeElement).toBe(repeatedAlert);

        // Editing clears the refusal notice.
        await typeInput("studentId", "2026-00002");
        expect(container.querySelector('#pay-lookup-error[role="alert"]')).toBeNull();
      },
    );

    it.each([
      {
        reference: "",
        studentId: "",
        message: "Enter your council PAY code and student ID.",
        refInvalid: "true",
        idInvalid: "true",
      },
      {
        reference: " ",
        studentId: "2026-00001",
        message: "Enter your council PAY code.",
        refInvalid: "true",
        idInvalid: null,
      },
      {
        reference: "PAY-AAAA-BBBB",
        studentId: " ",
        message: "Enter your student ID.",
        refInvalid: null,
        idInvalid: "true",
      },
    ])(
      "keeps missing-field validation without calling fetch: $message",
      async ({ reference, studentId, message, refInvalid, idInvalid }) => {
        await mountStatus();
        const codeField = await typeInput("reference", reference);
        const idField = await typeInput("studentId", studentId);
        await submitForm(container.querySelector<HTMLButtonElement>("button.pay-button"));

        expect(send).not.toHaveBeenCalled();
        const alert = container.querySelector<HTMLElement>('#pay-lookup-error[role="alert"]')!;
        expect(alert.textContent).toBe(message);
        expect(document.activeElement).toBe(alert);
        expect(codeField.getAttribute("aria-invalid")).toBe(refInvalid);
        expect(idField.getAttribute("aria-invalid")).toBe(idInvalid);
        expect(codeField.getAttribute("aria-describedby")).toBe(
          refInvalid ? "pay-lookup-help pay-lookup-error" : "pay-lookup-help",
        );
        expect(idField.getAttribute("aria-describedby")).toBe(
          idInvalid ? "pay-lookup-error" : null,
        );
      },
    );

    it.each([
      {
        name: "true 404 wrong student ID",
        mock: () => jsonResponse(404, { error: "Submission not found." }),
        expected: STATUS_NOT_FOUND,
      },
      {
        name: "true 404 carrying origin text in body",
        mock: () => jsonResponse(404, { error: "This request origin is not allowed." }),
        expected: STATUS_NOT_FOUND,
      },
      {
        name: "429 rate limit",
        mock: () => jsonResponse(429, { error: "Too many requests. Wait a minute and try again." }),
        expected: LOOKUP_RATE_LIMIT,
      },
      {
        name: "503 unavailable",
        mock: () => jsonResponse(503, { error: "Payments are temporarily unavailable." }),
        expected: STATUS_UNAVAILABLE,
      },
      {
        name: "200 incomplete body",
        mock: () => jsonResponse(200, { submission: null }),
        expected: STATUS_UNAVAILABLE,
      },
      {
        name: "network failure",
        mock: () => Promise.reject(new Error("Synthetic offline")),
        expected: CONNECTION_ERROR,
      },
    ])(
      "preserves neutral fields, alert focus, and existing copy for $name",
      async ({ mock, expected }) => {
        await mountStatus();
        const reference = await typeInput("reference", "PAY-AAAA-BBBB");
        const studentId = await typeInput("studentId", "2026-00001");
        send.mockImplementationOnce(async () => mock());
        await submitForm(container.querySelector<HTMLButtonElement>("button.pay-button"));

        const alert = container.querySelector<HTMLElement>('#pay-lookup-error[role="alert"]')!;
        expect(alert.textContent).toBe(expected);
        expect(document.activeElement).toBe(alert);
        expect(reference.value).toBe("PAY-AAAA-BBBB");
        expect(studentId.value).toBe("2026-00001");
        expect(reference.getAttribute("aria-invalid")).toBeNull();
        expect(studentId.getAttribute("aria-invalid")).toBeNull();
      },
    );

    it("recovers to verified status, clears student ID, focuses heading, and preserves separate clearance guidance", async () => {
      await mountStatus();
      await typeInput("reference", "PAY-AAAA-BBBB");
      const studentId = await typeInput("studentId", "2026-00001");
      const submit = container.querySelector<HTMLButtonElement>("button.pay-button")!;

      send.mockResolvedValueOnce(
        jsonResponse(403, { error: "This request origin is not allowed." }),
      );
      await submitForm(submit);
      expect(container.querySelector('#pay-lookup-error[role="alert"]')?.textContent).toBe(
        LOOKUP_ORIGIN_REFUSAL,
      );

      send.mockResolvedValueOnce(jsonResponse(200, { submission: verifiedSubmission }));
      await submitForm(submit);

      expect(container.querySelector('#pay-lookup-error[role="alert"]')).toBeNull();
      const region = container.querySelector<HTMLElement>('section[aria-label="Payment status"]')!;
      expect(region).not.toBeNull();
      const heading = region.querySelector("h2")!;
      expect(heading.textContent).toBe("Payment verified");
      expect(document.activeElement).toBe(heading);
      expect(region.textContent).toContain(CLEARANCE_GUIDANCE);
      expect(studentId.value).toBe("");
      const links = Array.from(region.querySelectorAll("a"));
      expect(links.map((link) => link.getAttribute("href"))).toEqual([
        "/contact",
        "/pay/receipt/PAY-AAAA-BBBB",
      ]);
    });
  });

  describe("ReceiptView", () => {
    it.each([
      {
        label: "standard server origin JSON refusal",
        response: () => jsonResponse(403, { error: "This request origin is not allowed." }),
      },
      {
        label: "raw text proxy 403 mentioning reference and student ID",
        response: () =>
          new Response("Forbidden origin for PAY-AAAA-BBBB and 2026-00001", {
            status: 403,
            headers: { "Content-Type": "text/plain" },
          }),
      },
    ])(
      "shows fixed student-safe reload guidance, reaches the announced recovery alert, and avoids blaming Student ID on real 403 ($label)",
      async ({ response }) => {
        await mountReceipt("PAY-AAAA-BBBB");
        const studentId = await typeInput("studentId", "2026-00001");
        const submit = container.querySelector<HTMLButtonElement>("button.pay-button")!;

        send.mockResolvedValueOnce(response());
        await submitForm(submit);

        const alert = container.querySelector<HTMLElement>('#pay-receipt-error[role="alert"]')!;
        expect(alert).not.toBeNull();
        expect(alert.textContent).toBe(LOOKUP_ORIGIN_REFUSAL);
        expect(alert.textContent).not.toMatch(
          /not allowed|origin|403|not found|couldn't find|PAY-AAAA-BBBB|2026-00001/i,
        );
        expect(alert.tabIndex).toBe(-1);
        expect(document.activeElement).toBe(alert);
        expect(frames.size).toBe(0);
        flushFrames();
        expect(document.activeElement).toBe(alert);
        expect(
          alert.compareDocumentPosition(submit) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeGreaterThan(0);

        expect(studentId.value).toBe("2026-00001");
        expect(studentId.getAttribute("aria-invalid")).toBeNull();
        expect(studentId.getAttribute("aria-describedby")).toBeNull();
        expect(submit.disabled).toBe(false);
        expect(container.querySelector("article.pay-receipt")).toBeNull();

        // Consecutive 403 after tabbing to Show receipt returns focus to the recovery alert.
        send.mockResolvedValueOnce(response());
        await submitForm(submit);
        const repeatedAlert = container.querySelector<HTMLElement>(
          '#pay-receipt-error[role="alert"]',
        )!;
        expect(repeatedAlert.textContent).toBe(LOOKUP_ORIGIN_REFUSAL);
        expect(document.activeElement).toBe(repeatedAlert);
        expect(frames.size).toBe(0);

        // Typing clears the refusal notice.
        await typeInput("studentId", "2026-00002");
        expect(container.querySelector('#pay-receipt-error[role="alert"]')).toBeNull();
      },
    );

    it("keeps missing Student ID validation and input focus without calling fetch", async () => {
      await mountReceipt("PAY-AAAA-BBBB");
      const studentId = container.querySelector<HTMLInputElement>('input[name="studentId"]')!;
      await submitForm(container.querySelector<HTMLButtonElement>("button.pay-button"));

      expect(send).not.toHaveBeenCalled();
      const alert = container.querySelector<HTMLElement>('#pay-receipt-error[role="alert"]')!;
      expect(alert.textContent).toBe("Enter your student ID.");
      expect(studentId.getAttribute("aria-invalid")).toBe("true");
      expect(studentId.getAttribute("aria-describedby")).toBe("pay-receipt-error");
      expect(document.activeElement).toBe(studentId);
    });

    it.each([
      {
        name: "true 404 wrong student ID",
        mock: () => jsonResponse(404, { error: "Submission not found." }),
        rawLeak: /Submission not found|404|PAY-AAAA-BBBB|WRONG/i,
      },
      {
        name: "true 404 carrying origin text in body",
        mock: () => jsonResponse(404, { error: "This request origin is not allowed." }),
        rawLeak: /not allowed|origin|404|PAY-AAAA-BBBB|WRONG/i,
      },
    ])(
      "keeps not-found copy, invalid marking, retained input, and input focus return for $name",
      async ({ mock, rawLeak }) => {
        await mountReceipt("PAY-AAAA-BBBB");
        const studentId = await typeInput("studentId", "WRONG");
        const submit = container.querySelector<HTMLButtonElement>("button.pay-button")!;

        send.mockImplementationOnce(async () => mock());
        await submitForm(submit);

        const alert = container.querySelector<HTMLElement>('#pay-receipt-error[role="alert"]')!;
        expect(alert).not.toBeNull();
        expect(alert.textContent).toBe(RECEIPT_NOT_FOUND);
        expect(alert.textContent).not.toMatch(rawLeak);
        expect(studentId.value).toBe("WRONG");
        expect(studentId.getAttribute("aria-invalid")).toBe("true");
        expect(studentId.getAttribute("aria-describedby")).toBe("pay-receipt-error");
        expect(submit.disabled).toBe(false);
        expect(container.querySelector("article.pay-receipt")).toBeNull();
        flushFrames();
        expect(document.activeElement).toBe(studentId);

        // Consecutive not-found failure remounts the alert and returns focus to Student ID.
        send.mockImplementationOnce(async () => mock());
        await submitForm(submit);
        const repeatedAlert = container.querySelector<HTMLElement>(
          '#pay-receipt-error[role="alert"]',
        )!;
        expect(repeatedAlert).not.toBeNull();
        expect(repeatedAlert).not.toBe(alert);
        expect(repeatedAlert.textContent).toBe(RECEIPT_NOT_FOUND);
        expect(studentId.value).toBe("WRONG");
        expect(studentId.getAttribute("aria-invalid")).toBe("true");
        expect(studentId.getAttribute("aria-describedby")).toBe("pay-receipt-error");
        flushFrames();
        expect(document.activeElement).toBe(studentId);

        // Editing clears the not-found notice.
        await typeInput("studentId", "2026-00001");
        expect(container.querySelector('#pay-receipt-error[role="alert"]')).toBeNull();
      },
    );

    it.each([
      {
        name: "429 rate limit",
        mock: () => jsonResponse(429, { error: "Too many requests. Wait a minute and try again." }),
        expected: LOOKUP_RATE_LIMIT,
        rawLeak:
          /Too many requests|429|not found|couldn't find|student id|PAY-AAAA-BBBB|2026-00001/i,
      },
      {
        name: "503 unavailable",
        mock: () => jsonResponse(503, { error: "Payments are temporarily unavailable." }),
        expected: RECEIPT_UNAVAILABLE,
        rawLeak: /temporarily|503|not found|couldn't find|student id|PAY-AAAA-BBBB|2026-00001/i,
      },
      {
        name: "200 missing receipt",
        mock: () => jsonResponse(200, { receipt: null }),
        expected: RECEIPT_UNAVAILABLE,
        rawLeak: /null|200|not found|couldn't find|student id|PAY-AAAA-BBBB|2026-00001/i,
      },
      {
        name: "200 non-JSON payload",
        mock: () =>
          new Response("Upstream gateway HTML for PAY-AAAA-BBBB and 2026-00001", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          }),
        expected: RECEIPT_UNAVAILABLE,
        rawLeak:
          /Upstream gateway|HTML|200|not found|couldn't find|student id|PAY-AAAA-BBBB|2026-00001/i,
      },
      {
        name: "network failure",
        mock: () => Promise.reject(new Error("Synthetic offline")),
        expected: CONNECTION_ERROR,
        rawLeak: /Synthetic offline|not found|couldn't find|student id|PAY-AAAA-BBBB|2026-00001/i,
      },
    ])(
      "handles $name neutrally, focuses and re-announces alert, retains input, and recovers",
      async ({ mock, expected, rawLeak }) => {
        await mountReceipt("PAY-AAAA-BBBB");
        const studentId = await typeInput("studentId", "2026-00001");
        const submit = container.querySelector<HTMLButtonElement>("button.pay-button")!;

        send.mockImplementationOnce(async () => mock());
        await submitForm(submit);

        const alert = container.querySelector<HTMLElement>('#pay-receipt-error[role="alert"]')!;
        expect(alert).not.toBeNull();
        expect(alert.textContent).toBe(expected);
        expect(alert.textContent).not.toMatch(rawLeak);
        expect(alert.tabIndex).toBe(-1);
        expect(document.activeElement).toBe(alert);
        expect(frames.size).toBe(0);
        flushFrames();
        expect(document.activeElement).toBe(alert);
        expect(
          alert.compareDocumentPosition(submit) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeGreaterThan(0);

        expect(studentId.value).toBe("2026-00001");
        expect(studentId.getAttribute("aria-invalid")).toBeNull();
        expect(studentId.getAttribute("aria-describedby")).toBeNull();
        expect(submit.disabled).toBe(false);
        expect(container.querySelector("article.pay-receipt")).toBeNull();

        // Consecutive service failure remounts the alert and returns focus to it.
        send.mockImplementationOnce(async () => mock());
        await submitForm(submit);
        const repeatedAlert = container.querySelector<HTMLElement>(
          '#pay-receipt-error[role="alert"]',
        )!;
        expect(repeatedAlert).not.toBeNull();
        expect(repeatedAlert).not.toBe(alert);
        expect(repeatedAlert.textContent).toBe(expected);
        expect(repeatedAlert.tabIndex).toBe(-1);
        expect(document.activeElement).toBe(repeatedAlert);
        expect(frames.size).toBe(0);
        flushFrames();
        expect(document.activeElement).toBe(repeatedAlert);
        expect(studentId.value).toBe("2026-00001");
        expect(studentId.getAttribute("aria-invalid")).toBeNull();
        expect(studentId.getAttribute("aria-describedby")).toBeNull();

        // Typing clears the notice and a later valid lookup unlocks the receipt.
        await typeInput("studentId", "2026-00002");
        expect(container.querySelector('#pay-receipt-error[role="alert"]')).toBeNull();

        send.mockResolvedValueOnce(jsonResponse(200, { receipt: validReceipt }));
        await submitForm(submit);
        expect(container.querySelector("form")).toBeNull();
        expect(container.textContent).not.toContain("2026-00002");
        const sheet = container.querySelector("article.pay-receipt")!;
        expect(sheet).not.toBeNull();
        expect(sheet.querySelector(".pay-receipt__word")?.textContent).toBe("VALID");
        expect(document.activeElement).toBe(
          sheet.querySelector<HTMLHeadingElement>("#pay-receipt-title"),
        );
      },
    );

    it("clears prior not-found invalid state when a retry hits a service error", async () => {
      await mountReceipt("PAY-AAAA-BBBB");
      const studentId = await typeInput("studentId", "WRONG");
      const submit = container.querySelector<HTMLButtonElement>("button.pay-button")!;

      send.mockResolvedValueOnce(jsonResponse(404, { error: "Submission not found." }));
      await submitForm(submit);
      expect(studentId.getAttribute("aria-invalid")).toBe("true");
      expect(studentId.getAttribute("aria-describedby")).toBe("pay-receipt-error");
      flushFrames();
      expect(document.activeElement).toBe(studentId);

      send.mockResolvedValueOnce(
        jsonResponse(503, { error: "Payments are temporarily unavailable." }),
      );
      await submitForm(submit);
      const alert = container.querySelector<HTMLElement>('#pay-receipt-error[role="alert"]')!;
      expect(alert.textContent).toBe(RECEIPT_UNAVAILABLE);
      expect(studentId.value).toBe("WRONG");
      expect(studentId.getAttribute("aria-invalid")).toBeNull();
      expect(studentId.getAttribute("aria-describedby")).toBeNull();
      expect(frames.size).toBe(0);
      expect(document.activeElement).toBe(alert);
    });

    it("recovers from 403 to unlocked receipt UX and preserves Check another student ID focus", async () => {
      await mountReceipt("PAY-AAAA-BBBB");
      await typeInput("studentId", "2026-00001");
      const submit = container.querySelector<HTMLButtonElement>("button.pay-button")!;

      send.mockResolvedValueOnce(
        jsonResponse(403, { error: "This request origin is not allowed." }),
      );
      await submitForm(submit);
      expect(container.querySelector('#pay-receipt-error[role="alert"]')?.textContent).toBe(
        LOOKUP_ORIGIN_REFUSAL,
      );

      send.mockResolvedValueOnce(jsonResponse(200, { receipt: validReceipt }));
      await submitForm(submit);

      expect(container.querySelector("form")).toBeNull();
      expect(container.textContent).not.toContain(
        "Enter the student ID used for this payment to see its receipt.",
      );
      expect(container.textContent).not.toContain("2026-00001");
      const sheet = container.querySelector("article.pay-receipt")!;
      expect(sheet).not.toBeNull();
      expect(sheet.querySelector(".pay-receipt__word")?.textContent).toBe("VALID");
      const heading = sheet.querySelector<HTMLHeadingElement>("#pay-receipt-title")!;
      expect(document.activeElement).toBe(heading);

      const another = [...container.querySelectorAll("button")].find(
        (button) => button.textContent === "Check another student ID",
      )!;
      expect(another).toBeDefined();
      await act(async () => another.click());
      flushFrames();
      const restoredInput = container.querySelector<HTMLInputElement>('input[name="studentId"]')!;
      expect(restoredInput.value).toBe("");
      expect(document.activeElement).toBe(restoredInput);
    });

    it("shows static not-found guidance for a malformed reference without calling fetch", async () => {
      await mountReceipt("NOT-A-PAY-CODE");
      expect(send).not.toHaveBeenCalled();
      expect(container.querySelector("form")).toBeNull();
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(RECEIPT_NOT_FOUND);
    });
  });
});
