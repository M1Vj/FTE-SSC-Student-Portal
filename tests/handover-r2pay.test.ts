import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";
import type { Payable } from "@/domain/payments";
import { PaymentForm } from "@/components/payments/payment-form";
import { draftKey, readDraft } from "@/components/payments/form-helpers";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/components/payments/form-helpers", async (original) => ({
  ...(await original<typeof import("@/components/payments/form-helpers")>()),
  postWithProgress: post,
}));
vi.mock("@/lib/files/compress-upload", () => ({
  MAX_RAW_UPLOAD_BYTES: 25 * 1024 * 1024,
  compressUploadFile: async (file: File) => ({ file, compressed: false }),
}));

const shirt = paymentFixtures()[0];
const jsdomModule = process.env.FTE_JSDOM_MODULE;
describe.skipIf(!jsdomModule)("payment attempt boundaries", () => {
  let dom: { window: Window & typeof globalThis };
  let createRoot: typeof import("react-dom/client").createRoot;
  let root: Root;
  let host: HTMLDivElement;
  const saved = vi.fn();
  const request = vi.fn();
  beforeAll(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><body></body>", { url: "https://example.invalid/pay/" });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("self", dom.window);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", request);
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
  beforeEach(() => {
    vi.useFakeTimers();
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    post.mockReset().mockResolvedValue({ status: 503, payload: {} });
    saved.mockReset();
    request.mockReset();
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

  async function render(payable: Payable = shirt, cash = false, key = "first") {
    await act(async () =>
      root.render(createElement(PaymentForm, { payable, cash, key, onSaved: saved })),
    );
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
  }
  const field = (name: string) => host.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const submit = async () => {
    await act(async () => {
      host
        .querySelector("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  };
  const recovery = () =>
    Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("original PAY code"),
    );
  async function fill(cash = false) {
    field("identity-studentId").value = "SYN-1";
    field("identity-name").value = "Synthetic";
    field("identity-program").value = "BSIT";
    field("identity-year").value = "3";
    field("transactionReference").value = "OR-123";
    if (!cash) field("proof").required = false;
    await act(async () => field("consent").click());
  }
  async function quantity(value: string) {
    const input = host.querySelector<HTMLInputElement>("#pay-quantity")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  it("rejects a legacy draft without a payable identity before restoring any student data", async () => {
    sessionStorage.setItem(
      draftKey(shirt.slug),
      JSON.stringify({ v: 1, fields: { "identity-name": "Old" } }),
    );
    await render();
    expect(readDraft(shirt.slug)).toBeNull();
    expect(field("identity-name").value).toBe("");
  });

  it("clears prior transfer evidence and consent when switching accounts before submission", async () => {
    await render({
      ...shirt,
      methods: [...shirt.methods, { ...shirt.methods[0], id: "other", accountNumber: "OTHER" }],
    });
    await fill();
    const proof = field("proof");
    await act(async () => host.querySelector<HTMLInputElement>('[value="other"]')!.click());
    expect(field("transactionReference").value).toBe("");
    expect(field("proof")).not.toBe(proof);
    expect(field("consent").checked).toBe(false);
  });

  it.each(["revised", "replaced", "cash-only", "repriced", "sold out"])(
    "keeps a private lookup but blocks reusing an attempt when the order is %s",
    async (state) => {
      await render();
      await fill();
      await submit();
      const original = readDraft(shirt.slug)!;
      expect(original.clientKey).toBeTruthy();
      const updated = { ...shirt };
      if (state === "revised") updated.version++;
      if (state === "replaced") updated.methods = [{ ...shirt.methods[0], accountNumber: "OTHER" }];
      if (state === "cash-only") updated.methods = [shirt.methods[1]];
      if (state === "repriced")
        updated.variants = shirt.variants.map((v) => ({ ...v, priceCents: 40000 }));
      if (state === "sold out") updated.variants = shirt.variants.map((v) => ({ ...v, stock: 0 }));
      await render(updated, false, "reload");
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      expect(readDraft(shirt.slug)).toEqual(original);
      expect(host.querySelector(".pay-transfer")).toBeNull();
      expect(host.querySelector('[type="submit"]:enabled')).toBeNull();
      expect(recovery()).toBeTruthy();
      await act(async () => recovery()!.click());
      const body = post.mock.calls[1][1] as FormData;
      expect([...body.keys()]).toEqual(["details"]);
      expect(JSON.parse(String(body.get("details")))).toEqual({
        payableId: shirt.id,
        clientKey: original.clientKey,
        identity: { studentId: "SYN-1" },
        transactionReference: "OR-123",
      });
    },
  );
  it("keeps the same order, payer and reference on a matching retry", async () => {
    await render();
    await fill();
    await submit();
    expect(recovery()).toBeTruthy();
    expect(field("identity-studentId").matches(":disabled")).toBe(true);
    expect(field("transactionReference").readOnly).toBe(true);
    expect(host.querySelector("#pay-quantity")!.matches(":disabled")).toBe(true);
    await submit();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1].get("details")).toEqual(post.mock.calls[0][1].get("details"));
  });
  it.each(["limit", "amount"])(
    "blocks transfers above the %s including half payments",
    async (kind) => {
      await render({
        ...shirt,
        allowHalfPayment: true,
        perPayerLimit: kind === "limit" ? 1 : 10,
        variants: shirt.variants.map((v) => ({
          ...v,
          priceCents: kind === "amount" ? 60000000 : 100,
        })),
      });
      await quantity("2");
      await act(async () => host.querySelector<HTMLInputElement>('[value="half"]')!.click());
      expect(host.querySelector(".pay-transfer")).toBeNull();
      expect(host.querySelector('[type="submit"]:enabled')).toBeNull();
      expect(host.textContent).toMatch(/limit|up to 1 /i);
    },
  );
  it("warns before showing the receiver when half payment is enabled, even with full selected", async () => {
    await render({ ...shirt, allowHalfPayment: true });
    const note = host.querySelector("#pay-balance-note")!;
    expect(note.textContent).toMatch(/remaining balance.*another order/i);
    expect(note.textContent).toMatch(/bring your receipt.*council.*confirm.*before sending/i);
    expect(note.compareDocumentPosition(host.querySelector(".pay-transfer")!) & 4).toBeTruthy();
    expect(host.querySelector<HTMLInputElement>('[value="full"]')!.checked).toBe(true);
    await act(async () => host.querySelector<HTMLInputElement>('[value="half"]')!.click());
    expect(host.querySelector("#pay-paid-display")?.textContent).toContain("225.00");
    expect(host.querySelector("#pay-balance-note")).toBeTruthy();
    await render(shirt);
    expect(host.querySelector("#pay-balance-note")).toBeNull();
  });
  it("never applies an old transaction to a newly selected receiver after a revision", async () => {
    await render();
    await fill();
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(readDraft(shirt.slug)?.fields.transactionReference).toBe("OR-123");
    await render({
      ...shirt,
      version: shirt.version + 1,
      methods: [{ ...shirt.methods[0], accountNumber: "NEW" }],
    });
    expect(host.querySelector(".pay-transfer")).toBeNull();
    await act(async () => field("paymentMethod").click());
    expect(field("transactionReference").value).toBe("");
    expect(field("consent").checked).toBe(false);
    await submit();
    expect(post).not.toHaveBeenCalled();
  });
  it("will not use a positive but mismatched amount as confirmation", async () => {
    await render();
    await fill();
    post.mockResolvedValueOnce({
      status: 201,
      payload: {
        submission: {
          reference: "PAY-AAAA-BBBB",
          payableTitle: shirt.title,
          paymentStatus: "Pending verification",
          totalCents: 123,
        },
      },
    });
    await submit();
    expect(host.querySelector(".pay-result")).toBeNull();
    expect(readDraft(shirt.slug)?.clientKey).toBeTruthy();
    expect(recovery()).toBeTruthy();
  });
  it("keeps account and student fields separate when a slug is reused", async () => {
    await render();
    await fill();
    await submit();
    await render({ ...shirt, id: paymentFixtures()[1].id });
    expect(field("identity-name").value).toBe("");
    expect(field("transactionReference").value).toBe("");
    expect(recovery()).toBeUndefined();
  });
  it("prevents an order from crossing the payer limit through multiple cart lines", async () => {
    await render({ ...shirt, perPayerLimit: 2 });
    const add = () => host.querySelector<HTMLButtonElement>(".pay-cart-add")!;
    await act(async () => add().click());
    const picker = host.querySelector("select")!;
    await act(async () => {
      picker.value = "M";
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => add().click());
    expect(add().disabled).toBe(true);
    expect(host.querySelector(".pay-cart-count")?.textContent).toContain("2 of 2");
    expect(host.querySelector(".pay-transfer")).toBeTruthy();
  });
  const confirmation = {
    id: "synthetic",
    reference: "PAY-AAAA-BBBB",
    transactionReference: "OR123",
    paymentStatus: "verified",
    payableId: shirt.id,
    payableVersion: shirt.version,
    paidCents: 45000,
    totalCents: 45000,
    paymentPlan: "full",
    identity: { studentId: "SYN-1" },
    method: { kind: "cash", id: "cash" },
    quantity: 1,
    lines: [{ variantId: "S-Polo", quantity: 1, unitCents: 45000 }],
  };
  it.each(["network", "server", "empty", "different receipt", "different payer"])(
    "blocks a second cash write after an unconfirmed %s outcome",
    async (kind) => {
      await render(shirt, true);
      await fill(true);
      if (kind === "network") request.mockRejectedValueOnce(new TypeError("offline"));
      else
        request.mockResolvedValueOnce(
          Response.json(
            {
              submission:
                kind === "empty"
                  ? undefined
                  : {
                      ...confirmation,
                      ...(kind === "different receipt" ? { transactionReference: "OTHER" } : {}),
                      ...(kind === "different payer" ? { identity: { studentId: "OTHER" } } : {}),
                    },
            },
            { status: kind === "server" ? 503 : 201 },
          ),
        );
      await submit();
      expect(saved).not.toHaveBeenCalled();
      expect(host.textContent).toMatch(/check.*submissions/i);
      expect(host.querySelector('[type="submit"]:enabled')).toBeNull();
      await submit();
      expect(request).toHaveBeenCalledTimes(1);
    },
  );
  it("permits correction after an explicit rejection and accepts one matching cash receipt", async () => {
    await render(shirt, true);
    await fill(true);
    request
      .mockResolvedValueOnce(Response.json({ error: "Check the receipt." }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ submission: confirmation }, { status: 201 }));
    await submit();
    expect(host.textContent).toContain("Check the receipt.");
    await submit();
    expect(saved).toHaveBeenCalledWith(confirmation);
    await submit();
    expect(request).toHaveBeenCalledTimes(2);
  });
});
