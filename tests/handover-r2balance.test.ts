import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ReceiptSheet } from "@/components/payments/receipt-view";
import { PaymentForm, PaymentResult } from "@/components/payments/payment-form";
import {
  installmentGuidance,
  installmentLabel,
  installmentPreview,
} from "@/components/payments/installment";
import { StatusLookup } from "@/components/payments/status-lookup";
import { paymentFixtures } from "@/domain/payments-fixture";
import {
  prepareSubmission,
  publicSubmission,
  transitionSubmission,
  type PaymentSubmission,
} from "@/domain/payments";
import { paymentReceipt } from "@/domain/payments-up1";

const payable = {
  ...paymentFixtures()[1],
  pricing: "fixed" as const,
  priceCents: 5001,
  perPayerLimit: 1,
  allowHalfPayment: true,
};
const input = {
  identity: { studentId: "SYN-1", name: "Synthetic", program: "BSIT", year: "3" },
  lines: [{ variantId: "base", quantity: 1 }],
  methodId: "gcash",
  paymentPlan: "half",
  transactionReference: "SYN-1",
  paidCents: 2501,
  consent: true,
};
const pending: PaymentSubmission = {
  ...prepareSubmission(payable, input, []),
  id: "synthetic",
  reference: "PAY-AAAA-BBBB",
  proofPath: "synthetic",
  audit: [],
};
const verified = transitionSubmission(pending, { action: "verified", version: 1 }, "officer");

it.each([false, true])("previews the exact split before payment (cash %s)", (cash) => {
  expect(installmentPreview(5001, cash)).toContain("₱25.00");
  expect(installmentPreview(5001, cash)).toContain(cash ? "accepting cash" : "sending money");
  expect(installmentPreview(5000, cash)).toContain("₱25.00");
  expect(installmentPreview(1, cash)).not.toContain("₱0.00");
  expect(installmentPreview(NaN, cash)).not.toContain("₱");
  const result = prepareSubmission(
    payable,
    { ...input, methodId: cash ? "cash" : "gcash" },
    [],
    cash,
  );
  expect(result.totalCents).toBe(2501);
  expect(result.paymentStatus).toBe(cash ? "verified" : "pending");
  const html = renderToStaticMarkup(createElement(PaymentForm, { payable, cash }));
  expect(html).toContain('value="half"');
  const fullOnly = renderToStaticMarkup(
    createElement(PaymentForm, { payable: { ...payable, allowHalfPayment: false }, cash }),
  );
  expect(fullOnly).not.toContain('value="half"');
});

it("keeps the original code and the wait instruction on a pending confirmation", () => {
  const html = renderToStaticMarkup(
    createElement(PaymentResult, { submission: publicSubmission(pending) }),
  );
  expect(html).toContain("₱25.00");
  expect(html).toContain("original PAY code PAY-AAAA-BBBB");
  expect(html).toContain("while you wait");
  expect(html).toContain("separate order");
});

it.each(["rejected", "cancelled", "refunded"] as const)(
  "never suggests settling a %s installment or a full payment",
  (paymentStatus) => {
    expect(installmentGuidance(publicSubmission({ ...verified, paymentStatus }))).toBeNull();
    expect(installmentGuidance(publicSubmission({ ...verified, paymentPlan: "full" }))).toBeNull();
  },
);

it.each([null, -1, 2501, 5003, 5001.5])(
  "keeps the officer contact step without projecting a balance from %s",
  (fullTotalCents) => {
    const record = { ...publicSubmission(pending), fullTotalCents };
    expect(installmentLabel(record)).toBe("Half payment");
    expect(installmentGuidance(record)).toContain("original PAY code PAY-AAAA-BBBB");
    expect(installmentGuidance(record)).not.toContain("₱");
  },
);

it.each(["gcash", "cash"])("a second %s submission cannot settle a capped order", (methodId) => {
  expect(verified).toMatchObject({ quantity: 1, totalCents: 2501, fullTotalCents: 5001 });
  const second = { ...input, transactionReference: "SYN-2", paidCents: 2500, methodId };
  expect(() => prepareSubmission(payable, second, [verified], methodId === "cash")).toThrow(
    /quantity limit/,
  );
  expect(() =>
    prepareSubmission({ ...payable, perPayerLimit: 2 }, second, [verified], methodId === "cash"),
  ).toThrow(/must cover ₱25.01/);
});

it("an officer verification cannot rewrite the installment as a settlement", () => {
  const result = transitionSubmission(
    pending,
    { action: "verified", version: 1, totalCents: 5001, paidCents: 5001, paymentPlan: "full" },
    "officer",
  );
  expect(result).toMatchObject({ totalCents: 2501, paidCents: 2501, paymentPlan: "half" });
});

it("prints the plan difference separately from any actual debt or reported transfer", () => {
  const receipt = paymentReceipt({ ...verified, paidCents: 6000 });
  const html = renderToStaticMarkup(createElement(ReceiptSheet, { receipt }));
  expect(html).toContain("₱50.01");
  expect(html).toContain("₱25.01");
  expect(html).toContain("₱25.00");
  expect(html).toContain("original PAY code PAY-AAAA-BBBB");
  expect(html).toContain("remaining balance");
  expect(html).not.toMatch(/₱60.00|you owe ₱|pay ₱25.00/i);
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
it.skipIf(!jsdomModule)("status gives guidance and clears it on a failed retry", async () => {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const { window } = new JSDOM("<!doctype html><body></body>", { url: "https://example.invalid/" });
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("window", window);
  vi.stubGlobal("self", window);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const key of ["document", "navigator", "HTMLElement", "FormData", "Event"])
    vi.stubGlobal(key, window[key]);
  const { createRoot } = await import("react-dom/client");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    const lookup = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ submission: publicSubmission(verified) }))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }));
    vi.stubGlobal("fetch", lookup);
    await act(async () => root.render(createElement(StatusLookup)));
    const form = host.querySelector("form")!;
    form.querySelector<HTMLInputElement>('[name="reference"]')!.value = verified.reference;
    const submit = async () => {
      form.querySelector<HTMLInputElement>('[name="studentId"]')!.value = "SYN-1";
      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
    };
    await submit();
    expect(document.activeElement).toBe(host.querySelector("h2"));
    expect(host.textContent).toContain("₱25.00");
    expect(host.textContent).toContain("original PAY code PAY-AAAA-BBBB");
    expect(host.textContent).toContain("does not confirm clearance");
    expect(host.querySelector('a[href="/contact"]')?.textContent).toContain("balance");
    await submit();
    expect(host.textContent).toContain("unavailable");
    expect(host.textContent).not.toContain("₱25.00");
  } finally {
    await act(async () => root.unmount());
    window.close();
    vi.unstubAllGlobals();
  }
});
