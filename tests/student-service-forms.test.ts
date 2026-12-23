import { act, createElement, type AnchorHTMLAttributes } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicAttendanceEvent } from "@/domain/event-attendance";
import { paymentFixtures } from "@/domain/payments-fixture";

// Mounted cases need an existing JSDOM installation; see tests/payments-lookup-refusal.test.ts.
const jsdomModule = process.env.FTE_JSDOM_MODULE;

const post = vi.hoisted(() => vi.fn());
vi.mock("next/link", () => ({
  default: ({ href, className, children }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
    createElement("a", { href, className }, children),
}));
vi.mock("@/components/payments/form-helpers", async (original) => ({
  ...(await original<typeof import("@/components/payments/form-helpers")>()),
  postWithProgress: post,
}));
vi.mock("@/lib/files/compress-upload", async (original) => ({
  ...(await original<typeof import("@/lib/files/compress-upload")>()),
  compressUploadFile: async (file: File) => ({ file, compressed: false, kind: "image" }),
}));

const shirt = paymentFixtures()[0]!;
const event: PublicAttendanceEvent = {
  title: "Synthetic Assembly",
  date: "2026-10-24",
  venue: "Main Hall",
  description: "",
  status: "open",
  fields: ["name"],
  sessions: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Morning",
      opensAt: "2026-10-24T00:00:00Z",
      closesAt: "2026-10-24T01:00:00Z",
    },
  ],
  code: "synthetic-code",
  selfCheckIn: true,
  registrationOpensAt: "2026-10-23T00:00:00Z",
  registrationClosesAt: "2026-10-24T01:00:00Z",
  requiredAttendees: { mode: "all" },
  privacyNotice: { version: "v1", controller: "Synthetic council", basis: "consent" },
} as PublicAttendanceEvent;
const placeholders = { studentId: "23-1-00241" };

describe.skipIf(!jsdomModule)("mounted student service forms", () => {
  let dom: { window: Window & typeof globalThis };
  let root: Root | null = null;
  let container: HTMLDivElement;
  let createRoot: typeof import("react-dom/client").createRoot;
  let PaymentForm: typeof import("@/components/payments/payment-form").PaymentForm;
  let StudentExcuse: typeof import("@/components/event-attendance/student-excuse").StudentExcuse;
  let StudentCheckIn: typeof import("@/components/event-attendance/student-check-in").StudentCheckIn;
  let PinCheckIn: typeof import("@/components/event-attendance/pin-check-in").PinCheckIn;
  let send: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeAll(async () => {
    const { JSDOM } = (await import(/* @vite-ignore */ jsdomModule!)) as {
      JSDOM: new (html: string, options: { url: string }) => typeof dom;
    };
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "https://synthetic.invalid/pay/org-shirt",
    });
    for (const key of [
      "window",
      "document",
      "navigator",
      "HTMLElement",
      "HTMLFormElement",
      "HTMLInputElement",
      "HTMLSelectElement",
      "HTMLTextAreaElement",
      "HTMLButtonElement",
      "Element",
      "Node",
      "Event",
      "File",
      "FileReader",
      "FormData",
      "localStorage",
      "sessionStorage",
    ] as const) {
      vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
    }
    vi.stubGlobal("self", dom.window);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => setTimeout(run, 0));
    dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
    dom.window.matchMedia = vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    ({ createRoot } = await import("react-dom/client"));
    ({ PaymentForm } = await import("@/components/payments/payment-form"));
    ({ StudentExcuse } = await import("@/components/event-attendance/student-excuse"));
    ({ StudentCheckIn } = await import("@/components/event-attendance/student-check-in"));
    ({ PinCheckIn } = await import("@/components/event-attendance/pin-check-in"));
  });

  beforeEach(() => {
    post.mockReset();
    dom.window.localStorage.clear();
    dom.window.sessionStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    // Requests stay pending so the forms remain in their sending state.
    send = vi.fn<typeof fetch>(() => new Promise(() => {}));
    vi.stubGlobal("fetch", send);
    post.mockImplementation(() => new Promise(() => {}));
  });

  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = null;
    container.remove();
  });

  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  const mount = async (node: Parameters<Root["render"]>[0]) => {
    root = createRoot(container);
    await act(async () => root!.render(node));
    await settle();
  };
  const field = <T extends HTMLElement = HTMLInputElement>(name: string) =>
    container.querySelector<T>(`[name="${name}"]`)!;
  const type = (name: string, value: string) =>
    act(async () => {
      const node = field<HTMLInputElement | HTMLTextAreaElement>(name);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), "value")!.set!.call(node, value);
      node.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  const tick = (name: string) => act(async () => field(name).click());
  const attach = (name: string, file: File) =>
    act(async () => {
      Object.defineProperty(field(name), "files", { configurable: true, value: [file] });
      field(name).dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
  const submit = async (times = 1) => {
    const form = container.querySelector("form")!;
    await act(async () => {
      for (let i = 0; i < times; i++)
        form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await settle();
  };
  const fillPayment = async () => {
    await type("identity-studentId", "SYN-1");
    await type("identity-name", "Synthetic Student");
    await type("identity-program", "BSEd");
    await type("identity-year", "3");
    await type("transactionReference", "123456");
  };

  it("sends one payment when two submits arrive before React re-renders", async () => {
    await mount(createElement(PaymentForm, { payable: shirt }));
    await fillPayment();
    await tick("consent");
    // JSDOM cannot attach a chosen file to FormData, so drop the native requirement.
    field("proof").required = false;
    await submit(2);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("sends one excuse when two submits arrive before React re-renders", async () => {
    await mount(
      createElement(StudentExcuse, { event, deadline: "2026-10-31T00:00:00Z", closed: false }),
    );
    await type("studentId", "SYN-1");
    await type("name", "Synthetic Student");
    await type("reason", "Synthetic reason that is long enough.");
    await tick("sessionIds");
    await tick("consent");
    await submit(2);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("puts the missing consent message in the privacy panel and focuses the checkbox", async () => {
    await mount(createElement(PaymentForm, { payable: shirt }));
    await fillPayment();
    field("proof").required = false;
    await submit();
    const error = container.querySelector("#pay-field-error")!;
    expect(error.textContent).toBe("Agree to the privacy notice to continue.");
    expect(error.closest("section")?.getAttribute("aria-labelledby")).toBe(
      "payment-privacy-heading",
    );
    expect(document.activeElement).toBe(field("consent"));
    expect(post).not.toHaveBeenCalled();
  });

  it("reports the first payment problem in page order when a later file is also wrong", async () => {
    await mount(createElement(PaymentForm, { payable: shirt }));
    await attach("proof", new dom.window.File(["x"], "notes.txt", { type: "text/plain" }));
    await submit();
    expect(document.activeElement).toBe(field("identity-studentId"));
    expect(container.querySelector("#pay-field-error")?.textContent).toBe(
      "Complete the Student ID field.",
    );
  });

  it.each([
    [
      "registration",
      () =>
        createElement(StudentCheckIn, {
          event,
          initialTime: Date.parse("2026-10-24T00:30:00Z"),
          studentPlaceholders: placeholders,
        }),
    ],
    [
      "PIN check-in",
      () =>
        createElement(PinCheckIn, {
          event,
          now: Date.parse("2026-10-24T00:30:00Z"),
          studentPlaceholders: placeholders,
        }),
    ],
    [
      "excuse",
      () =>
        createElement(StudentExcuse, {
          event,
          deadline: "2026-10-31T00:00:00Z",
          closed: false,
          studentPlaceholders: placeholders,
        }),
    ],
  ])("keeps focus on a wrongly formatted student ID and explains it there: %s", async (_, view) => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-10-24T00:30:00Z") });
    try {
      await mount(view());
      await type("studentId", "wrong");
      await type("name", "Synthetic Student");
      await submit();
    } finally {
      vi.useRealTimers();
    }
    const input = field("studentId");
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const alerts = [...container.querySelectorAll('[role="alert"]')];
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.textContent).toContain("Student ID must follow the format");
    expect(alerts[0]!.closest(".ea-input-field")).toBe(input.closest(".ea-input-field"));
    expect(input.getAttribute("aria-describedby")).toContain(alerts[0]!.id);
    expect(send).not.toHaveBeenCalled();
  });

  it("brings a repeated missing-session error back into focus", async () => {
    await mount(
      createElement(StudentExcuse, { event, deadline: "2026-10-31T00:00:00Z", closed: false }),
    );
    await type("studentId", "SYN-1");
    await type("name", "Synthetic Student");
    await type("reason", "Synthetic reason that is long enough.");
    await submit();
    const alert = container.querySelector<HTMLElement>("#ea-excuse-sessions-error")!;
    expect(document.activeElement).toBe(alert);
    field("reason").focus();
    await submit();
    expect(document.activeElement).toBe(container.querySelector("#ea-excuse-sessions-error"));
    expect(send).not.toHaveBeenCalled();
  });
});
