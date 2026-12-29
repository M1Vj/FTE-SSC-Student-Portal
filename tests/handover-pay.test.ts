import { receiverReply } from "./receiver-fixture";
import { act, createElement, type AnchorHTMLAttributes, type ReactElement } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";
import PayablePage from "../app/(site)/pay/[slug]/page";
import { draftKey, isPublicConfirmation, readDraft } from "@/components/payments/form-helpers";
import { PaymentForm, PaymentResult } from "@/components/payments/payment-form";
import { ReceiptView } from "@/components/payments/receipt-view";
import { StatusLookup } from "@/components/payments/status-lookup";

vi.mock("next/link", () => ({
  default: ({ href, children }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
    createElement("a", { href }, children),
}));
const loadPayable = vi.hoisted(() => vi.fn());
vi.mock("@/server/payments/store", () => ({
  getPayable: loadPayable,
  remainingVariantStock: async () => ({}),
}));
vi.mock("@/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: async () => ({}),
}));
vi.mock("@/lib/files/compress-upload", () => ({
  MAX_RAW_UPLOAD_BYTES: 25 * 1024 * 1024,
  compressUploadFile: async (file: File) => ({ file, compressed: false }),
}));

const payable = paymentFixtures()[1];
const submission = {
  reference: "PAY-AAAA-BBBB",
  payableTitle: payable.title,
  paymentStatus: "Verified",
  paymentPlan: "full" as const,
  totalCents: 5000,
  fullTotalCents: null,
  verifyWithinDays: 2,
  receiptEmail: "s•••@example.invalid",
  createdAt: "2026-01-01T00:00:00Z",
  name: "S***",
  studentId: "S***",
  fulfilmentStatus: null,
  councilContact: "Council desk",
  reason: null,
};

const receipt = {
  ...submission,
  lines: [{ label: "Contribution", quantity: 1, unitCents: 5000, totalCents: 5000 }],
  method: "GCash",
  validity: "VALID",
  verifiedAt: "2026-01-02T00:00:00Z",
  checkedAt: "2026-01-03T00:00:00Z",
};

it.each(["closed", "cash-only", "unavailable"])(
  "students can still check status when a collection is %s",
  async (state) => {
    if (state === "unavailable") loadPayable.mockRejectedValueOnce(new Error("Offline"));
    else
      loadPayable.mockResolvedValueOnce(
        state === "closed"
          ? { ...payable, status: "closed" }
          : { ...payable, methods: payable.methods.filter((method) => method.kind === "cash") },
      );
    const html = renderToStaticMarkup(
      await PayablePage({ params: Promise.resolve({ slug: payable.slug }) }),
    );
    expect(loadPayable).toHaveBeenCalledWith(payable.slug, true);
    expect(html).toContain('href="/pay/status"');
    expect(html).toContain("before paying again");
    expect(html).not.toContain("Submit payment");
  },
);

it("a pending submission still explains review and receipt delivery", () => {
  const html = renderToStaticMarkup(
    createElement(PaymentResult, {
      submission: { ...submission, paymentStatus: "Pending verification" },
    }),
  );
  expect(html).toContain("within 2 days");
  expect(html).toContain("email your receipt");
});

it.each([
  ["Verified", "does not confirm clearance"],
  ["Rejected", "correction instructions"],
  ["Cancelled", "does not confirm a refund"],
  ["Refunded", "Check your receiving account"],
])(
  "a recovered %s record gives current guidance without promising review",
  (paymentStatus, cue) => {
    const html = renderToStaticMarkup(
      createElement(PaymentResult, {
        submission: { ...submission, paymentStatus },
        recovered: true,
      }),
    );
    expect(html).toContain(cue);
    expect(html).not.toMatch(/will check|email your receipt|within 2 days/i);
  },
);

it.each([
  { paymentStatus: "unknown" },
  { totalCents: -1 },
  { totalCents: 1.5 },
  { payableTitle: " " },
])("an unusable confirmation cannot clear a retry draft (%j)", (patch) =>
  expect(isPublicConfirmation({ ...submission, ...patch })).toBe(false),
);

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("student recovery in a synthetic DOM", () => {
  let dom: { window: Window & typeof globalThis };
  let createRoot: typeof import("react-dom/client").createRoot;
  let root: Root | undefined;
  let host: HTMLDivElement;

  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><body></body>", {
      pretendToBeVisual: true,
      url: "https://example.invalid/pay/",
    });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("self", dom.window);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    for (const key of [
      "document",
      "navigator",
      "HTMLElement",
      "HTMLInputElement",
      "HTMLSelectElement",
      "FormData",
      "File",
      "sessionStorage",
      "Event",
    ] as const)
      vi.stubGlobal(key, dom.window[key]);
    dom.window.HTMLElement.prototype.scrollIntoView = vi.fn();
    ({ createRoot } = await import("react-dom/client"));
  });
  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    host?.remove();
    sessionStorage.clear();
    vi.useRealTimers();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  async function mount(element: ReactElement) {
    if (element.type === PaymentForm) vi.stubGlobal("fetch", async () => receiverReply(payable));
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root!.render(element));
  }
  function field(name: string) {
    return host.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  }
  function submit() {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }

  it.each(["server", "timeout", "abort", "malformed"])(
    "keeps the retry key through %s failure, reload and duplicate clicks",
    async (failure) => {
      vi.useFakeTimers();
      const requests: {
        key: string;
        finish: (status: number, response: unknown) => void;
        fail: () => void;
      }[] = [];
      vi.stubGlobal(
        "XMLHttpRequest",
        class {
          upload = {};
          onload!: () => void;
          onabort!: () => void;
          ontimeout!: () => void;
          open() {}
          send(body: FormData) {
            requests.push({
              key: JSON.parse(String(body.get("details"))).clientKey,
              fail: () => (failure === "timeout" ? this.ontimeout() : this.onabort()),
              finish: (status, response) => {
                Object.assign(this, { status, response });
                this.onload();
              },
            });
          }
        },
      );
      await mount(createElement(PaymentForm, { payable }));
      for (const [name, value] of Object.entries({
        "identity-name": "Synthetic",
        "identity-studentId": "SYNTHETIC",
        "identity-program": "BSIT",
        "identity-year": "3",
        transactionReference: "REFERENCE-001",
      }))
        field(name).value = value;
      async function sendProof() {
        // JSDOM has no file picker. Compression and the request transport are doubles.
        field("proof").required = false;
        await act(async () => field("consent").click());
        await act(async () => {
          submit();
          submit();
        });
      }
      await sendProof();
      expect(requests).toHaveLength(1);
      const key = requests[0].key;
      expect(key).toBeTruthy();
      expect(readDraft(payable.slug)?.clientKey).toBe(key);
      await act(async () => {
        if (failure === "server") requests[0].finish(503, { error: "Temporary outage" });
        else if (failure === "malformed")
          requests[0].finish(200, { submission: { ...submission, totalCents: -1 } });
        else requests[0].fail();
      });
      expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/don.t pay again/i);
      expect(host.querySelector(".pay-transfer, .pay-copy, .pay-qr")).toBeNull();
      expect(host.querySelector(".pay-reveal")).toBeTruthy();
      expect(host.textContent).toMatch(/review only/i);
      expect(readDraft(payable.slug)?.clientKey).toBe(key);
      await act(async () => root!.render(createElement(PaymentForm, { payable, key: "reload" })));
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(host.querySelector(".pay-restored")?.textContent).toMatch(/don.t pay again/i);
      expect(field("transactionReference").value).toBe("REFERENCE-001");
      expect(field("consent").checked).toBe(false);
      await sendProof();
      expect(requests.map((request) => request.key)).toEqual([key, key]);
      expect(host.querySelector<HTMLButtonElement>(".pay-restored button")?.disabled).toBe(true);
      await act(async () => requests[1].finish(200, { recovered: true, submission }));
      expect(host.textContent).toContain(submission.reference);
      expect(readDraft(payable.slug)).toBeNull();
    },
  );

  it.each([{ fields: null }, { fields: { "identity-name": {} } }, { fields: {}, options: "S" }])(
    "ignores damaged session data instead of crashing draft restoration (%j)",
    (value) => {
      sessionStorage.setItem(draftKey(payable.slug), JSON.stringify({ v: 1, ...value }));
      expect(readDraft(payable.slug)).toBeNull();
    },
  );

  it.each(["status", "receipt"])(
    "a mismatched %s result retains the ID for a retry",
    async (kind) => {
      const code = "PAY-CCCC-DDDD";
      await mount(
        kind === "status"
          ? createElement(StatusLookup)
          : createElement(ReceiptView, { reference: code }),
      );
      if (kind === "status") field("reference").value = code;
      field("studentId").value = "SYNTHETIC";
      vi.stubGlobal("fetch", async () =>
        Response.json({
          submission,
          receipt,
        }),
      );
      await act(async () => submit());
      expect(host.querySelector('[role="alert"]')?.textContent).toContain("unavailable");
      expect(field("studentId").value).toBe("SYNTHETIC");
      expect(host.querySelector(".pay-receipt, .pay-task-link")).toBeNull();
    },
  );

  it.each([
    { paymentStatus: "Cancelled" },
    { verifiedAt: null },
    { lines: [] },
    { lines: [{ ...receipt.lines[0]!, quantity: 2 }] },
    { totalCents: receipt.totalCents + 1 },
    { name: "Unmasked student" },
    { studentId: "UNMASKED" },
  ])("an unusable receipt cannot unlock printing, but a valid retry can (%j)", async (patch) => {
    await mount(createElement(ReceiptView, { reference: submission.reference }));
    field("studentId").value = "SYNTHETIC";
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ receipt: { ...receipt, ...patch } }))
        .mockResolvedValueOnce(Response.json({ receipt })),
    );
    await act(async () => submit());
    expect(host.textContent).toContain("unavailable");
    expect(host.textContent).not.toContain("Print or save as PDF");
    await act(async () => submit());
    expect(host.textContent).toContain("Print or save as PDF");
  });

  it("clears the displayed payment and receipt link when the student edits the lookup", async () => {
    await mount(createElement(StatusLookup));
    const code = field("reference");
    code.value = "payaaaabbbb";
    field("studentId").value = "SYNTHETIC";
    vi.stubGlobal("fetch", async () => Response.json({ submission }));
    await act(async () => submit());
    expect(host.textContent).toContain("View receipt");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        code,
        "PAY-CCCC-DDDD",
      );
      code.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.textContent).not.toContain("View receipt");
    expect(host.textContent).not.toContain(submission.reference);
  });

  it("saves the latest edit on app switch and never resaves a discarded draft", async () => {
    vi.useFakeTimers();
    await mount(createElement(PaymentForm, { payable }));
    const name = field("identity-name");
    name.value = "Synthetic";
    await act(async () => {
      name.dispatchEvent(new Event("input", { bubbles: true }));
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(readDraft(payable.slug)?.fields["identity-name"]).toBe("Synthetic");
    await act(async () => root!.render(createElement(PaymentForm, { payable, key: "reload" })));
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    await act(async () => host.querySelector<HTMLButtonElement>(".pay-restored button")!.click());
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(sessionStorage.getItem(draftKey(payable.slug))).toBeNull();
  });
});
