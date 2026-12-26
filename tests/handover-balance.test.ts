import { receiverReply } from "./receiver-fixture";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";
import {
  prepareSubmission,
  publicSubmission,
  type Payable,
  type PaymentSubmission,
} from "@/domain/payments";
import { paymentReceipt } from "@/domain/payments-up1";
import { PaymentForm, PaymentResult } from "@/components/payments/payment-form";
import { readDraft, writeDraft } from "@/components/payments/form-helpers";
import { deliverReceipt } from "@/server/payments/email";
import { compressUploadFile } from "@/lib/files/compress-upload";

const sample = vi.hoisted(() => ({
  messages: [] as { text: string }[],
  submission: null as PaymentSubmission | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/files/compress-upload", () => ({
  MAX_RAW_UPLOAD_BYTES: 25 * 1024 * 1024,
  compressUploadFile: vi.fn(),
}));
vi.mock("@/server/payments/store", () => ({
  paymentBackend: () => ({ mode: "sandbox" }),
  getSubmission: async () => sample.submission,
  getPayable: async () => null,
}));
vi.mock("@/server/payments/upgrade-store", () => ({
  claimDelivery: async () => ({ status: "sending" }),
  finishDelivery: async () => {},
  readSmtp: async () => null,
  upgradeSandbox: () => sample,
}));

const shirt = paymentFixtures()[0];
function submission(paymentPlan: "half" | "full"): PaymentSubmission {
  const p = { ...paymentFixtures()[1], minimumCents: 5001, allowHalfPayment: true };
  return {
    ...prepareSubmission(
      p,
      {
        identity: { studentId: "TEST-01", name: "Synthetic", program: "BSIT", year: "3" },
        lines: [{ variantId: "base", quantity: 1, unitCents: 5001 }],
        paymentPlan,
        methodId: "gcash",
        transactionReference: "SYNTHETIC-1",
        paidCents: 6000,
        consent: true,
      },
      [],
    ),
    id: "synthetic",
    reference: "PAY-AAAA-BBBB",
    proofPath: "synthetic",
    identity: { email: "payer@example.invalid" },
    receiptEmailConsent: true,
    paymentStatus: "verified",
    audit: [{ action: "verified", actor: "officer", at: "2026-01-01T00:00:00Z", reason: "" }],
  };
}

it.each(["half", "full"] as const)(
  "emails the saved %s amount without claiming the reported transfer",
  async (plan) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.invalid");
    try {
      const s = submission(plan);
      sample.submission = s;
      sample.messages.length = 0;
      await deliverReceipt(s.id);
      expect(sample.messages).toHaveLength(1);
      const { text } = sample.messages[0];
      expect(text).not.toContain("₱60.00");
      if (plan === "half") {
        expect(text).toContain("Verified half payment: ₱25.01");
        expect(text).toContain("Full order value: ₱50.01");
        expect(text).toMatch(/remaining balance/i);
        expect(text).not.toContain("Verified order value: ₱25.01");
      } else {
        expect(text).toContain("Verified order value: ₱50.01");
        expect(text).not.toMatch(/half payment|remaining balance/i);
      }
      expect(text).toContain(paymentReceipt(s).amountLabel);
    } finally {
      vi.unstubAllEnvs();
    }
  },
);

it.each(["pending", "verified"] as const)(
  "distinguishes a %s installment from any remaining dues",
  (paymentStatus) => {
    const record = publicSubmission({ ...submission("half"), paymentStatus });
    const html = renderToStaticMarkup(createElement(PaymentResult, { submission: record }));
    expect(html).toContain("₱25.01");
    expect(html).toContain("₱50.01");
    expect(html).toMatch(/remaining balance/i);
    expect(html).not.toMatch(/need to pay again|₱60.00/);
  },
);

const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("student order in a synthetic DOM", () => {
  let dom: { window: Window & typeof globalThis };
  let host: HTMLDivElement;
  let root: Root;
  let createRoot: typeof import("react-dom/client").createRoot;
  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><body></body>", {
      pretendToBeVisual: true,
      url: "https://example.invalid/pay/",
    });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("self", dom.window);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(fn, 1));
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
    await act(async () => root.unmount());
    host.remove();
    sessionStorage.clear();
    vi.useRealTimers();
  });
  afterAll(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });
  async function mount(payable = shirt) {
    vi.useFakeTimers();
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await render(payable, "first");
  }
  async function render(payable: Payable, key: string) {
    vi.stubGlobal("fetch", async () => receiverReply(payable));
    await act(async () => root.render(createElement(PaymentForm, { payable, key })));
    await tick(1);
  }
  async function tick(ms: number) {
    await act(async () => {
      vi.advanceTimersByTime(ms);
    });
  }
  const button = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!;
  const transfer = () => host.querySelector(".pay-transfer");
  async function reveal() {
    expect(transfer()).toBeNull();
    await act(async () => button(".pay-reveal").click());
    expect(transfer()).toBeTruthy();
  }

  it("keeps a deliberately empty cart empty through an app switch and reload", async () => {
    await mount();
    await reveal();
    await act(async () => button(".pay-cart-add").click());
    await act(async () => button(".pay-cart-remove").click());
    await tick(20);
    expect(document.activeElement).toBe(button(".pay-cart-add"));
    expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
    expect(button('[type="submit"]').disabled).toBe(true);
    expect(readDraft(shirt.slug)?.cart).toEqual([]);
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(readDraft(shirt.slug)?.cart).toEqual([]);
    await render(shirt, "reload");
    expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
    expect(host.textContent).toMatch(/order is empty/i);
    await act(async () => button(".pay-cart-add").click());
    await reveal();
    expect(button('[type="submit"]').disabled).toBe(false);
  });

  it.each(["missing", "revised"])(
    "requires a new choice for a %s draft receiver, even with a single method",
    async (state) => {
      await mount();
      await act(async () => button(".pay-cart-add").click());
      await tick(410);
      const saved = readDraft(shirt.slug)!;
      expect(saved.methodId).toBe("gcash");
      if (state === "missing") writeDraft(shirt.slug, { ...saved, methodId: "removed" });
      const updated = state === "missing" ? shirt : { ...shirt, version: shirt.version + 1 };
      await render(updated, "reload");
      expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
      expect(host.textContent).toMatch(/receiving account/i);
      expect(button('[type="submit"]').disabled).toBe(true);
      await tick(410);
      await render(updated, "second");
      expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
      await act(async () => button('[name="paymentMethod"]').click());
      await reveal();
      expect(button('[type="submit"]').disabled).toBe(false);
    },
  );

  it("hides a receiver changed under the same ID while the form is mounted", async () => {
    await mount();
    await reveal();
    await render({ ...shirt, version: shirt.version + 1 }, "first");
    expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
    expect(button('[type="submit"]').disabled).toBe(true);
  });

  it.each(["timer", "pageshow", "visibilitychange", "submit"])(
    "blocks expired instructions and new submissions on %s",
    async (event) => {
      const deadline = Date.now() + 10000;
      await mount({ ...shirt, closesAt: new Date(deadline).toISOString() });
      await reveal();
      if (event === "timer") await tick(10000);
      else {
        vi.setSystemTime(deadline);
        await act(async () => {
          const target =
            event === "submit"
              ? host.querySelector("form")!
              : event === "visibilitychange"
                ? document
                : window;
          target.dispatchEvent(new Event(event, { bubbles: true, cancelable: true }));
        });
      }
      expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
      expect(host.textContent).toMatch(/closed/i);
      expect(host.querySelector('a[href="/pay/status"]')).toBeTruthy();
      expect(host.querySelector('[type="submit"]')).toBeNull();
    },
  );

  it("does not start an upload if compression crosses the deadline", async () => {
    const deadline = Date.now() + 10000;
    await mount({ ...shirt, closesAt: new Date(deadline).toISOString() });
    const transport = vi.fn();
    vi.stubGlobal("XMLHttpRequest", transport);
    vi.mocked(compressUploadFile).mockImplementationOnce(async (file) => {
      vi.setSystemTime(deadline);
      return { file, compressed: false, kind: "image", originalBytes: file.size };
    });
    for (const name of [
      "identity-studentId",
      "identity-name",
      "identity-program",
      "identity-year",
      "transactionReference",
    ]) {
      host.querySelector<HTMLInputElement>(`[name="${name}"]`)!.value = "Synthetic";
    }
    host.querySelector<HTMLInputElement>('[name="proof"]')!.required = false;
    await act(async () => button('[name="consent"]').click());
    await act(async () => button('[type="submit"]').click());
    expect(compressUploadFile).toHaveBeenCalledOnce();
    expect(transport).not.toHaveBeenCalled();
    expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
    expect(host.textContent).toMatch(/closed/i);
  });

  it("can recover a lost response after closing without posting proof or a new order", async () => {
    const clientKey = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
    const fields = { "identity-studentId": "TEST-01", transactionReference: "SYNTHETIC-1" };
    writeDraft(shirt.slug, { v: 1, payableId: shirt.id, fields, clientKey, methodId: "gcash" });
    const confirmation = publicSubmission(submission("half"));
    const requests: FormData[] = [];
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        upload = {};
        onload!: () => void;
        open() {}
        send(body: FormData) {
          requests.push(body);
          Object.assign(this, {
            status: 200,
            response: { recovered: requests.length > 1, submission: confirmation },
          });
          this.onload();
        }
      },
    );
    await mount({ ...shirt, closesAt: new Date(Date.now() + 1000).toISOString() });
    await tick(1000);
    await act(async () => button("button").click());
    expect(readDraft(shirt.slug)?.clientKey).toBe(clientKey);
    expect(host.textContent).toMatch(/couldn’t confirm/i);
    await act(async () => button("button").click());
    expect(requests).toHaveLength(2);
    for (const body of requests) {
      expect([...body.keys()]).toEqual(["details"]);
      expect(JSON.parse(String(body.get("details")))).toEqual({
        payableId: shirt.id,
        clientKey,
        identity: { studentId: "TEST-01" },
        transactionReference: fields.transactionReference,
      });
    }
    expect(host.textContent).toContain(confirmation.reference);
    expect(readDraft(shirt.slug)).toBeNull();
  });
});
