import { receiverReply } from "./receiver-fixture";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { paymentFixtures } from "@/domain/payments-fixture";
import type { Payable } from "@/domain/payments";
import PayablePage from "../app/(site)/pay/[slug]/page";
import { PaymentForm } from "@/components/payments/payment-form";
import { draftKey, readDraft } from "@/components/payments/form-helpers";

const loadPayable = vi.hoisted(() => vi.fn());
vi.mock("@/server/payments/store", () => ({
  getPayable: loadPayable,
  remainingVariantStock: async () => ({}),
}));
vi.mock("@/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: async () => ({}),
}));

const post = vi.hoisted(() => vi.fn());
vi.mock("@/components/payments/form-helpers", async (original) => ({
  ...(await original<typeof import("@/components/payments/form-helpers")>()),
  postWithProgress: post,
}));
const compress = vi.hoisted(() => vi.fn(async (file: File) => ({ file, compressed: false })));
vi.mock("@/lib/files/compress-upload", () => ({
  MAX_RAW_UPLOAD_BYTES: 25 * 1024 * 1024,
  compressUploadFile: compress,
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
    dom = new JSDOM("<!doctype html><body></body>", {
      pretendToBeVisual: true,
      url: "https://example.invalid/pay/",
    });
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
    if (!cash) request.mockImplementation(async () => receiverReply(payable));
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
  const submission = {
    reference: "PAY-AAAA-BBBB",
    payableTitle: shirt.title,
    paymentStatus: "Pending verification",
    totalCents: 45000,
  };
  function delayReply() {
    let finish!: (reply: { status: number; payload: object }) => void;
    post.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    return finish;
  }
  async function checkOriginal(clientKey: string) {
    expect(recovery()).toBeTruthy();
    post.mockResolvedValueOnce({ status: 200, payload: { recovered: true, submission } });
    await act(async () => recovery()!.click());
    const body = post.mock.calls.at(-1)![1] as FormData;
    expect([...body.keys()]).toEqual(["details"]);
    expect(JSON.parse(String(body.get("details")))).toEqual({
      payableId: shirt.id,
      clientKey,
      identity: { studentId: "SYN-1" },
      transactionReference: "OR-123",
    });
    expect(host.textContent).toContain(submission.reference);
    expect(readDraft(shirt.slug)).toBeNull();
  }

  const transfer = () =>
    host.querySelector(".pay-transfer, .pay-copy, .pay-qr img, .pay-collection-instructions");
  function delayRead() {
    let finish!: (value: Response) => void;
    request.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    return finish;
  }
  const showQr = async () => {
    await act(async () =>
      host.querySelector<HTMLButtonElement>(".pay-qr-disclosure > button")!.click(),
    );
  };
  const reveal = async () => {
    const button = host.querySelector<HTMLButtonElement>(".pay-reveal")!;
    await act(async () => button.click());
  };
  it.each([393, 1440])(
    "keeps the receiver and QR absent until explicit checks at %ipx",
    async (width) => {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: () => ({
          matches: width >= 768,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }),
      });
      const method = {
        ...shirt.methods[0],
        qrUrl: "/only-after-check.png",
        instructions: "Synthetic method text",
      };
      const p = { ...shirt, methods: [method], instructions: "Synthetic collection text" };
      await render(p);
      expect({
        name: host.textContent!.includes(method.accountName),
        number: host.textContent!.includes(method.accountNumber),
        qr: !!host.querySelector(".pay-qr img"),
        autoOpen: !!host.querySelector(".pay-qr-disclosure[open]"),
      }).toEqual({ name: false, number: false, qr: false, autoOpen: false });
      expect(request).not.toHaveBeenCalled();
      const first = delayRead();
      await reveal();
      expect(transfer()).toBeNull();
      expect(host.textContent).not.toContain(p.instructions);
      expect(host.textContent).not.toContain(method.instructions);
      await act(async () => first(receiverReply(p)));
      expect(host.textContent).toContain(method.accountName);
      expect(host.textContent).toContain(method.accountNumber);
      expect(host.textContent).toContain(method.instructions);
      expect(host.textContent).toContain(p.instructions);
      expect(host.textContent).toMatch(/15 seconds/i);
      expect(host.textContent).toMatch(/confirm.*recipient/i);
      expect(host.querySelector(".pay-qr img")).toBeNull();
      const qr = host.querySelector<HTMLButtonElement>(".pay-qr-disclosure > button")!;
      expect(qr.getAttribute("aria-expanded")).toBe("false");
      const pending = delayRead();
      await act(async () => qr.click());
      expect(host.querySelector(".pay-qr img")).toBeNull();
      await act(async () => pending(receiverReply(p)));
      expect(qr.getAttribute("aria-expanded")).toBe("true");
      expect(host.querySelector(".pay-qr img")?.getAttribute("src")).toBe(method.qrUrl);
      expect(host.textContent).toMatch(/saved QR.*screenshot/i);
      await act(async () => qr.click());
      expect(host.querySelector(".pay-qr img")).toBeNull();
      expect(request).toHaveBeenCalledTimes(2);
    },
  );

  it("hides a rotated account within 15 seconds even while focused, without another read", async () => {
    const method = { ...shirt.methods[0], qrUrl: "/old.png" };
    const p = { ...shirt, methods: [method] };
    await render(p);
    await reveal();
    const copy = host.querySelector<HTMLButtonElement>(".pay-copy")!;
    copy.focus();
    expect(host.textContent).toContain(method.accountName);
    request.mockImplementation(async () =>
      receiverReply({ ...p, methods: [{ ...method, accountNumber: "ROTATED" }] }),
    );
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(host.textContent).not.toContain(method.accountName);
    expect(host.textContent).not.toContain(method.accountNumber);
    expect(transfer()).toBeNull();
    expect(host.textContent).toMatch(/expired/i);
    expect(request).toHaveBeenCalledOnce();
    await reveal();
    expect(transfer()).toBeNull();
    expect(host.textContent).not.toContain("ROTATED");
    expect(host.textContent).toMatch(/don.t send money/i);
  });
  it.each(["blur", "pagehide", "offline", "visibilitychange"])(
    "withdraws an open QR on %s and requires another check on return without resetting evidence",
    async (event) => {
      const method = { ...shirt.methods[0], qrUrl: "/synthetic-qr.png" };
      await render({ ...shirt, methods: [method] });
      await fill();
      const proof = field("proof");
      const file = new File(["synthetic"], "proof.png", { type: "image/png" });
      Object.defineProperty(proof, "files", { value: [file] });
      await reveal();
      await showQr();
      expect(host.querySelector(".pay-qr img")).toBeTruthy();
      await act(async () => {
        (event === "visibilitychange" ? document : window).dispatchEvent(new Event(event));
        expect(transfer()).toBeNull();
      });
      await act(async () => {
        window.dispatchEvent(new Event("online"));
        window.dispatchEvent(new Event("focus"));
        window.dispatchEvent(new Event("pageshow"));
      });
      expect(request).toHaveBeenCalledTimes(2);
      expect(transfer()).toBeNull();
      expect(host.textContent).not.toContain(method.accountName);
      expect(host.textContent).not.toContain(method.accountNumber);
      expect(field("proof").files?.[0]).toBe(file);
      expect(field("transactionReference").value).toBe("OR-123");
      expect(field("consent").checked).toBe(true);
      await reveal();
      expect(transfer()).toBeTruthy();
      expect(host.querySelector(".pay-qr img")).toBeNull();
    },
  );

  it("aborts a pending QR save at the original deadline, even after several successful checks", async () => {
    const p = { ...shirt, methods: [{ ...shirt.methods[0], qrUrl: "/synthetic.png" }] };
    await render(p);
    await reveal();
    await act(async () => {
      vi.advanceTimersByTime(14_000);
    });
    await showQr();
    const save = host.querySelector<HTMLButtonElement>(".pay-qr button")!;
    const open = vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      const late = delayRead();
      await act(async () => save.click());
      expect(request).toHaveBeenCalledTimes(3);
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
      expect(request.mock.calls[2][1].signal.aborted).toBe(true);
      expect(transfer()).toBeNull();
      await act(async () => late(receiverReply(p)));
      expect(open).not.toHaveBeenCalled();
      expect(transfer()).toBeNull();
    } finally {
      open.mockRestore();
    }
  });

  it("cancels a pending reveal with Escape and hides on demand without moving focus outside", async () => {
    const late = delayRead();
    await render();
    const check = host.querySelector<HTMLButtonElement>(".pay-reveal")!;
    check.focus();
    await act(async () => {
      check.click();
      check.click();
    });
    expect(request).toHaveBeenCalledOnce();
    await act(async () => {
      check.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(request.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => late(receiverReply(shirt)));
    expect(transfer()).toBeNull();
    await reveal();
    expect(transfer()!.contains(document.activeElement)).toBe(true);
    const hide = Array.from(host.querySelectorAll("button")).find(
      (el) => el.textContent === "Hide account details",
    )!;
    hide.focus();
    await act(async () => hide.click());
    expect(transfer()).toBeNull();
    expect(document.activeElement).toBe(host.querySelector(".pay-reveal"));
  });

  it("rejects a stalled response body and ignores its completion after a successful retry", async () => {
    await render();
    let release!: (body: unknown) => void;
    request.mockResolvedValueOnce({
      status: 200,
      json: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    });
    await reveal();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(request.mock.calls[0][1].signal.aborted).toBe(true);
    expect(transfer()).toBeNull();
    expect(host.textContent).toMatch(/couldn.t confirm/i);
    await reveal();
    expect(transfer()).toBeTruthy();
    await act(async () => release({ version: 999 }));
    expect(transfer()).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("checks before showing account, QR and instructions, and withdraws on return without clearing proof", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    });
    const p = { ...shirt, methods: [{ ...shirt.methods[0], qrUrl: "/synthetic-qr.png" }] };
    const first = delayRead();
    await render(p);
    await reveal();
    expect(transfer()).toBeNull();
    await act(async () => first(receiverReply(p)));
    expect(host.querySelector(".pay-qr img")).toBeNull();
    await showQr();
    expect(host.querySelector(".pay-qr img")).toBeTruthy();
    await fill();
    const proof = field("proof");
    const file = new File(["synthetic"], "proof.png", { type: "image/png" });
    Object.defineProperty(proof, "files", { value: [file] });
    expect(request).toHaveBeenCalledTimes(2);
    const stale = delayRead();
    await act(async () => {
      window.dispatchEvent(new Event("pageshow"));
    });
    expect(transfer()).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
    await reveal();
    await act(async () =>
      stale(receiverReply({ ...p, methods: [{ ...p.methods[0], accountNumber: "changed" }] })),
    );
    expect(transfer()).toBeNull();
    expect(host.textContent).not.toContain(p.methods[0].accountNumber);
    expect(host.textContent).toMatch(/don.t send money/i);
    expect(field("proof").files?.[0]).toBe(file);
    expect(field("transactionReference").value).toBe("OR-123");
    expect(request.mock.calls.map(([url, init]) => [url, init.cache, init.body])).toEqual(
      Array(3).fill(["/api/pay/receiver?slug=org-shirt&method=gcash", "no-store", undefined]),
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("expires without polling and refuses copy even when the timer was suspended", async () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await render();
    await reveal();
    expect(request).toHaveBeenCalledOnce();
    const copy = host.querySelector<HTMLButtonElement>('[aria-label^="Copy number"]')!;
    await act(async () => copy.click());
    expect(request).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenCalledWith(shirt.methods[0].accountNumber);
    vi.setSystemTime(Date.now() + 15_001);
    await act(async () => copy.click());
    expect(request).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenCalledOnce();
    expect(transfer()).toBeNull();
    const retry = Array.from(host.querySelectorAll("button")).find((el) =>
      el.textContent?.includes("Check receiving account"),
    )!;
    await act(async () => retry.click());
    expect(transfer()).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(transfer()).toBeNull();
    expect(request).toHaveBeenCalledTimes(3); // Initial display, guarded copy, manual retry.
  });

  it("ignores superseded, timed out and offline reads and retains a pending lookup on remount", async () => {
    await render();
    await fill();
    await submit();
    const key = readDraft(shirt.slug)!.clientKey!;
    const old = delayRead();
    await render(shirt, false, "again");
    await reveal();
    expect(transfer()).toBeNull();
    await act(async () => {
      window.dispatchEvent(new Event("offline"));
    });
    await act(async () => old(receiverReply(shirt)));
    expect(transfer()).toBeNull();
    const late = delayRead();
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(request).toHaveBeenCalledOnce();
    await reveal();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(request.mock.calls.at(-1)![1].signal.aborted).toBe(true);
    await act(async () => late(receiverReply(shirt)));
    expect(transfer()).toBeNull();
    expect(host.textContent).toMatch(/keep your proof/i);
    expect(readDraft(shirt.slug)?.clientKey).toBe(key);
    await checkOriginal(key);
  });

  it("rejects an old method response, a malformed success and an old version on return", async () => {
    const other = { ...shirt.methods[0], id: "other", accountNumber: "OTHER" };
    const first = delayRead();
    await render({ ...shirt, methods: [shirt.methods[0], other] });
    await reveal();
    request.mockResolvedValueOnce(Response.json({ ok: true }));
    await act(async () => host.querySelector<HTMLInputElement>("[value=other]")!.click());
    await reveal();
    await act(async () => first(receiverReply(shirt)));
    expect(transfer()).toBeNull();
    request.mockResolvedValueOnce(
      receiverReply({ ...shirt, version: shirt.version + 1, methods: [other] }),
    );
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await reveal();
    expect(transfer()).toBeNull();
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("withdraws on blur, stays hidden on return and rejects partial or contradictory successes", async () => {
    await render();
    await reveal();
    expect(transfer()).toBeTruthy();
    await act(async () => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(transfer()).toBeNull();
    const partial = delayRead();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(request).toHaveBeenCalledOnce();
    await reveal();
    expect(request).toHaveBeenCalledTimes(2);
    expect(transfer()).toBeNull();
    const body = await receiverReply(shirt).json();
    await act(async () => partial(Response.json(body, { status: 206 })));
    expect(transfer()).toBeNull();
    request.mockResolvedValueOnce(Response.json({ ...body, ok: false }));
    await act(async () => {
      window.dispatchEvent(new Event("pageshow"));
    });
    await reveal();
    expect(transfer()).toBeNull();
    expect(host.textContent).toMatch(/couldn.t confirm/i);
    expect(post).not.toHaveBeenCalled();
  });

  function clipboard() {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    return writeText;
  }

  it.each(["number", "amount"])(
    "checks the current receiver before copying %s inside the display window",
    async (kind) => {
      const writeText = clipboard();
      await render();
      await reveal();
      await fill();
      const copy = host.querySelector<HTMLButtonElement>(`[aria-label^="Copy ${kind}"]`)!;
      copy.focus();
      const finish = delayRead();
      await act(async () => {
        copy.click();
        copy.click();
      });
      expect(writeText).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledTimes(2);
      expect(host.textContent).not.toContain(shirt.methods[0].accountNumber);
      await act(async () =>
        finish(
          receiverReply({ ...shirt, methods: [{ ...shirt.methods[0], accountNumber: "ROTATED" }] }),
        ),
      );
      expect(transfer()).toBeNull();
      expect(host.textContent).not.toContain("ROTATED");
      expect(document.activeElement?.textContent).toBe("Check receiving account");
      expect(field("transactionReference").value).toBe("OR-123");
      expect(writeText).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    },
  );

  it.each(["offline", "unmount", "amount", "timeout"])(
    "never copies after a late matching answer following %s",
    async (event) => {
      const writeText = clipboard();
      await render();
      await reveal();
      const finish = delayRead();
      const copy = host.querySelector<HTMLButtonElement>('[aria-label^="Copy amount"]')!;
      await act(async () => copy.click());
      if (event === "amount") await quantity("2");
      else
        await act(async () => {
          if (event === "offline") window.dispatchEvent(new Event("offline"));
          if (event === "unmount") root.render(null);
          if (event === "timeout") await vi.advanceTimersByTimeAsync(10_000);
        });
      await act(async () => finish(receiverReply(shirt)));
      expect(writeText).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    },
  );

  it.each(["copy", "qr", "outside"])(
    "manages focus at receiver expiry and through a delayed retry from %s",
    async (origin) => {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
      });
      await render({ ...shirt, methods: [{ ...shirt.methods[0], qrUrl: "/synthetic-qr.png" }] });
      await reveal();
      const outside = field("identity-name");
      const target =
        origin === "outside"
          ? outside
          : host.querySelector<HTMLElement>(
              origin === "copy" ? ".pay-copy" : ".pay-qr-disclosure > button",
            )!;
      target.focus();
      await act(async () => {
        vi.advanceTimersByTime(15_000);
      });
      const retry = Array.from(host.querySelectorAll("button")).find(
        (el) => el.textContent === "Check receiving account",
      )!;
      expect(document.activeElement).toBe(origin === "outside" ? outside : retry);
      retry.focus();
      const finish = delayRead();
      await act(async () => retry.click());
      expect(document.activeElement).toBe(retry);
      if (origin === "outside") outside.focus();
      await act(async () => finish(Response.json({}, { status: 429 })));
      expect(document.activeElement).toBe(origin === "outside" ? outside : retry);
      await act(async () => retry.click());
      expect(transfer()).toBeTruthy();
      if (origin === "outside") expect(document.activeElement).toBe(outside);
      else expect(transfer()!.contains(document.activeElement)).toBe(true);
      expect(post).not.toHaveBeenCalled();
    },
  );

  it.each(["show", "save"])(
    "rechecks QR %s against a same-version rotation and never follows a replacement",
    async (operation) => {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: () => ({
          matches: operation === "save",
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }),
      });
      const method = { ...shirt.methods[0], qrUrl: "/test-old.png" };
      await render({ ...shirt, methods: [method] });
      await reveal();
      if (operation === "save") await showQr();
      const trigger = host.querySelector<HTMLElement>(
        operation === "show" ? ".pay-qr-disclosure > button" : ".pay-qr button, .pay-qr a",
      )!;
      const open = vi
        .spyOn(window.HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});
      try {
        const finish = delayRead();
        trigger.focus();
        await act(async () => trigger.click());
        expect(host.querySelector(".pay-qr img")).toBeNull();
        await act(async () =>
          finish(receiverReply({ ...shirt, methods: [{ ...method, qrUrl: "/test-new.png" }] })),
        );
        expect(transfer()).toBeNull();
        expect(open).not.toHaveBeenCalled();
        expect(document.activeElement?.textContent).toBe("Check receiving account");
        expect(post).not.toHaveBeenCalled();
      } finally {
        open.mockRestore();
      }
    },
  );

  it("refuses a delayed copy when the disclosure expires during the live read", async () => {
    const writeText = clipboard();
    await render();
    await reveal();
    const trigger = host.querySelector<HTMLButtonElement>('[aria-label^="Copy number"]')!;
    await act(async () => {
      vi.advanceTimersByTime(14_000);
    });
    const finish = delayRead();
    await act(async () => trigger.click());
    await act(async () => {
      vi.advanceTimersByTime(1_001);
    });
    await act(async () => finish(receiverReply(shirt)));
    expect(writeText).not.toHaveBeenCalled();
    expect(transfer()).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  const changedPayable = {
    status: 409,
    payload: {
      error: "This payable or privacy notice changed. Reload and review it before submitting.",
    },
  };

  it.each([400, 404, 409])(
    "withdraws the old receiver on a coded %s independent of translated copy",
    async (status) => {
      await render();
      await reveal();
      expect(transfer()).toBeTruthy();
      await fill();
      post.mockResolvedValueOnce({
        status,
        payload: {
          error: "Hindi na magagamit ang koleksiyong ito.",
          code: "payment_details_unavailable",
        },
      });
      await submit();
      expect(
        host.querySelector(".pay-reveal, .pay-transfer, .pay-copy, .pay-qr, [type=submit]:enabled"),
      ).toBeNull();
      expect(recovery()).toBeDefined();
      await submit();
      expect(post).toHaveBeenCalledTimes(1);
    },
  );

  it("withdraws a stale receiver on the first 409 without discarding the selected proof", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    });
    const payable = { ...shirt, methods: [{ ...shirt.methods[0], qrUrl: "/synthetic-qr.png" }] };
    await render(payable);
    await reveal();
    await showQr();
    expect(host.querySelector(".pay-copy")).toBeTruthy();
    expect(host.querySelector(".pay-qr img")).toBeTruthy();
    await fill();
    const proof = field("proof");
    const file = new File(["synthetic"], "proof.png", { type: "image/png" });
    Object.defineProperty(proof, "files", { value: [file] });
    post.mockResolvedValueOnce(changedPayable);
    await submit();
    expect(
      host.querySelector(".pay-reveal, .pay-transfer, .pay-copy, .pay-qr, [type=submit]:enabled"),
    ).toBeNull();
    expect(host.textContent).not.toContain(shirt.methods[0].accountNumber);
    expect(host.textContent).toMatch(/don.t (pay|send money) again/i);
    expect(host.textContent).toMatch(/keep your proof/i);
    expect(field("proof").files?.[0]).toBe(file);
    expect(field("transactionReference").value).toBe("OR-123");
    await submit();
    expect(post).toHaveBeenCalledTimes(1);
    await render(payable, false, "reload");
    expect(host.querySelector(".pay-reveal, .pay-transfer, [type=submit]:enabled")).toBeNull();
  });

  it.each(["before", "after"])(
    "withdraws the receiver when a first 409 arrives %s reopening the same attempt",
    async (when) => {
      const finish = delayReply();
      await render();
      await fill();
      await submit();
      const key = readDraft(shirt.slug)!.clientKey;
      expect(key).toBeTruthy();
      await act(async () => root.render(null));
      if (when === "after") {
        await render();
        await reveal();
        expect(transfer()).toBeTruthy();
      }
      await act(async () => finish(changedPayable));
      if (when === "before") await render();
      expect(host.querySelector(".pay-reveal")).toBeNull();
      expect(readDraft(shirt.slug)?.clientKey).toBe(key);
      expect(recovery()).toBeTruthy();
      expect(host.querySelector(".pay-transfer, .pay-copy, [type=submit]:enabled")).toBeNull();
    },
  );

  function fillRemainingQuota() {
    const key = draftKey(shirt.slug);
    const draft = sessionStorage.getItem(key)!;
    expect(draft).toContain("OR-123");
    // JSDOM's default quota counts UTF-16 code units in both keys and values.
    const remaining = 5_000_000 - key.length - draft.length - "other".length;
    sessionStorage.setItem("other", "x".repeat(remaining));
    expect(() => sessionStorage.setItem("probe", "x")).toThrow(/quota/i);
  }

  it.each(["confirmed", "unconfirmed"])(
    "does not revive an unsent draft when quota blocks the pending key and upload is %s",
    async (outcome) => {
      await render();
      await fill();
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      fillRemainingQuota();
      if (outcome === "confirmed")
        post.mockResolvedValueOnce({ status: 201, payload: { submission } });
      else post.mockRejectedValueOnce(new TypeError("offline"));
      await submit();
      expect(post).toHaveBeenCalledTimes(1);
      if (outcome === "confirmed") {
        expect(host.textContent).toContain(submission.reference);
        expect(sessionStorage.getItem(draftKey(shirt.slug))).toBeNull();
      } else {
        expect(recovery()).toBeTruthy();
        await render(shirt, false, "return");
        if (recovery()) {
          const body = post.mock.calls[0][1] as FormData;
          await checkOriginal(JSON.parse(String(body.get("details"))).clientKey);
        } else {
          expect(field("identity-studentId")?.value).not.toBe("SYN-1");
          expect(field("transactionReference")?.value).not.toBe("OR-123");
        }
      }
    },
  );

  it("keeps the receiver withdrawn when storage fills between upload and first 409", async () => {
    const finish = delayReply();
    await render();
    await fill();
    await submit();
    const key = readDraft(shirt.slug)!.clientKey;
    expect(key).toBeTruthy();
    fillRemainingQuota();
    await act(async () => finish(changedPayable));
    expect(host.querySelector(".pay-reveal, .pay-transfer, [type=submit]:enabled")).toBeNull();
    await render(shirt, false, "return");
    expect(readDraft(shirt.slug)?.clientKey).toBe(key);
    expect(recovery()).toBeTruthy();
    expect(host.querySelector(".pay-reveal, .pay-transfer, [type=submit]:enabled")).toBeNull();
  });

  it("keeps only lookup fields when even the first text snapshot cannot fit", async () => {
    // Leave room for a compact record, but not a receiver, name or order.
    sessionStorage.setItem("other", "x".repeat(5_000_000 - "other".length - 360));
    await render();
    await fill();
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(readDraft(shirt.slug)).toBeNull();
    await submit();
    const key = JSON.parse(post.mock.calls[0][1].get("details")).clientKey;
    const compact = readDraft(shirt.slug)!;
    expect(compact.clientKey).toBe(key);
    expect(compact.fields).toEqual({
      "identity-studentId": "SYN-1",
      transactionReference: "OR-123",
    });
    expect(compact.totalCents).toBe(submission.totalCents);
    expect(compact.receiverKey).toBeUndefined();
    expect(compact.orderKey).toBeUndefined();
    await render(shirt, false, "return");
    expect(host.querySelector("form, .pay-transfer, .pay-copy, .pay-qr")).toBeNull();
    post.mockResolvedValueOnce({
      status: 200,
      payload: { recovered: true, submission: { ...submission, totalCents: 1 } },
    });
    await act(async () => recovery()!.click());
    expect(host.textContent).not.toContain(submission.reference);
    expect(readDraft(shirt.slug)).toEqual(compact);
    loadPayable.mockResolvedValueOnce({ ...shirt, status: "closed" });
    const page = await PayablePage({ params: Promise.resolve({ slug: shirt.slug }) });
    await act(async () => root.render(page));
    expect(host.querySelector("form, .pay-transfer")).toBeNull();
    await checkOriginal(key);
  });

  it("promotes the last saved snapshot with the latest reference even if a longer edit cannot fit", async () => {
    await render();
    await fill();
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    fillRemainingQuota();
    field("transactionReference").value = "OR-123-UPDATED";
    await submit();
    const details = JSON.parse(post.mock.calls[0][1].get("details"));
    expect(readDraft(shirt.slug)).toMatchObject({
      clientKey: details.clientKey,
      fields: { transactionReference: "OR-123-UPDATED" },
    });
    await render(shirt, false, "return");
    expect(host.querySelector("form, .pay-transfer")).toBeNull();
    await act(async () => recovery()!.click());
    expect(JSON.parse(post.mock.calls[1][1].get("details")).transactionReference).toBe(
      "OR-123-UPDATED",
    );
  });

  it("removes only the owned text when all writes fail after typing and keeps a mounted lookup", async () => {
    await render();
    await fill();
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(readDraft(shirt.slug)?.fields.transactionReference).toBe("OR-123");
    const denied = vi.spyOn(window.Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Unavailable", "QuotaExceededError");
    });
    try {
      await submit();
      expect(readDraft(shirt.slug)).toBeNull();
      expect(host.textContent).toMatch(/before leaving/i);
      await checkOriginal(JSON.parse(post.mock.calls[0][1].get("details")).clientKey);
    } finally {
      denied.mockRestore();
    }
  });

  it.each([201, 409])(
    "preserves newer keyless edits when an older form submits and receives %i",
    async (status) => {
      await render();
      await fill();
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      const original = readDraft(shirt.slug)!;
      const updated = { ...original, fields: { ...original.fields, "identity-name": "Updated" } };
      sessionStorage.setItem(draftKey(shirt.slug), JSON.stringify(updated));
      post.mockResolvedValueOnce(
        status === 409 ? changedPayable : { status, payload: { submission } },
      );
      await submit();
      expect(post).toHaveBeenCalledOnce();
      expect(readDraft(shirt.slug)).toEqual(updated);
    },
  );

  it.each(["slug", "payable", "student", "reference"])(
    "does not withdraw another %s even if the client key is copied",
    async (change) => {
      const finish = delayReply();
      await render();
      await fill();
      await submit();
      const original = readDraft(shirt.slug)!;
      const payable = { ...shirt };
      if (change === "slug") payable.slug = "another-collection";
      if (change === "payable") payable.id = paymentFixtures()[1].id;
      const other = { ...original, payableId: payable.id };
      if (change === "student") other.fields["identity-studentId"] = "SYN-2";
      if (change === "reference") other.fields.transactionReference = "OR-OTHER";
      sessionStorage.setItem(draftKey(payable.slug), JSON.stringify(other));
      await render(payable, false, "different");
      await reveal();
      expect(host.querySelector(".pay-transfer")).toBeTruthy();
      await act(async () => finish(changedPayable));
      expect(host.querySelector(".pay-transfer")).toBeTruthy();
      expect(readDraft(payable.slug, payable.id)).toEqual(other);
    },
  );

  it("withdraws a reopened receiver even when the detached 409 arrives at quota", async () => {
    const finish = delayReply();
    await render();
    await fill();
    await submit();
    const key = readDraft(shirt.slug)!.clientKey!;
    fillRemainingQuota();
    await render(shirt, false, "reopen");
    await reveal();
    expect(host.querySelector(".pay-transfer")).toBeTruthy();
    await act(async () => finish(changedPayable));
    expect(host.querySelector(".pay-reveal, .pay-transfer, [type=submit]:enabled")).toBeNull();
    await render(shirt, false, "return");
    expect(host.querySelector(".pay-reveal, .pay-transfer, [type=submit]:enabled")).toBeNull();
    expect(host.textContent).not.toContain("Start over");
    await checkOriginal(key);
  });

  it("allows correction with a new key when the rejected attempt only fit as a lookup", async () => {
    sessionStorage.setItem("other", "x".repeat(5_000_000 - "other".length - 360));
    await render();
    await fill();
    post.mockResolvedValueOnce({ status: 400, payload: { error: "Check your reference." } });
    await submit();
    expect(field("transactionReference").readOnly).toBe(false);
    expect(recovery()).toBeUndefined();
    field("transactionReference").value = "OR-FIXED";
    await submit();
    const original = JSON.parse(post.mock.calls[0][1].get("details"));
    const corrected = JSON.parse(post.mock.calls[1][1].get("details"));
    expect(corrected.clientKey).not.toBe(original.clientKey);
    expect(readDraft(shirt.slug)).toMatchObject({
      clientKey: corrected.clientKey,
      fields: { transactionReference: "OR-FIXED" },
    });
  });

  it("cancels a reopened retry still preparing proof when the first 409 arrives", async () => {
    const finish = delayReply();
    await render();
    await fill();
    await submit();
    await render(shirt, false, "retry");
    field("proof").required = false;
    await act(async () => field("consent").click());
    let resume!: () => void;
    compress.mockImplementationOnce(async (file: File) => {
      await new Promise<void>((resolve) => {
        resume = resolve;
      });
      return { file, compressed: false };
    });
    await submit();
    expect(resume).toBeTypeOf("function");
    await act(async () => finish(changedPayable));
    await act(async () => resume());
    expect(host.querySelector(".pay-reveal, .pay-transfer, [type=submit]:enabled")).toBeNull();
    expect(post).toHaveBeenCalledOnce();
    expect(recovery()).toBeTruthy();
  });

  it("keeps a rejected receiver withdrawn across same-document visits if even smaller writes are denied", async () => {
    const finish = delayReply();
    await render();
    await fill();
    await submit();
    const key = readDraft(shirt.slug)!.clientKey!;
    await act(async () => root.render(null));
    const denied = vi.spyOn(window.Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Unavailable", "SecurityError");
    });
    try {
      await act(async () => finish(changedPayable));
      await render();
      expect(host.querySelector(".pay-reveal, .pay-transfer, [type=submit]:enabled")).toBeNull();
      expect(recovery()).toBeTruthy();
    } finally {
      denied.mockRestore();
    }
    await render(shirt, false, "return");
    expect(host.querySelector(".pay-reveal, .pay-transfer, [type=submit]:enabled")).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(draftKey(shirt.slug))!).receiverStale).toBe(true);
    await checkOriginal(key);
  });

  it.each([400, 409, 201])(
    "a delayed %i cannot replace a newer attempt after reopening the same slug",
    async (status) => {
      const finish = delayReply();
      await render();
      await fill();
      await submit();
      const first = readDraft(shirt.slug)!;
      await render(shirt, false, "reopened");
      const reset = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent === "Start over",
      )!;
      await act(async () => reset.click());
      await fill();
      field("transactionReference").value = "OR-NEW";
      await submit();
      const newer = readDraft(shirt.slug)!;
      expect(newer.clientKey).toBeTruthy();
      expect(newer.clientKey).not.toBe(first.clientKey);
      await act(async () =>
        finish({
          status,
          payload: status === 201 ? { submission } : { error: "Details changed." },
        }),
      );
      expect(readDraft(shirt.slug)).toEqual(newer);
      await render(shirt, false, "reload");
      expect(field("transactionReference").value).toBe("OR-NEW");
    },
  );

  it("keeps the original lookup when success arrives after leaving without seeing the code", async () => {
    const finish = delayReply();
    await render();
    await fill();
    await submit();
    const key = readDraft(shirt.slug)!.clientKey!;
    await render(paymentFixtures()[1]);
    await act(async () => finish({ status: 201, payload: { submission } }));
    await render();
    await checkOriginal(key);
  });

  it("offers only lookup after a lost reply, closure and full page remount", async () => {
    await render();
    await fill();
    post.mockRejectedValueOnce(new TypeError("offline"));
    await submit();
    const key = readDraft(shirt.slug)!.clientKey!;
    loadPayable.mockResolvedValueOnce({ ...shirt, status: "closed", version: shirt.version + 1 });
    const page = await PayablePage({ params: Promise.resolve({ slug: shirt.slug }) });
    await act(async () => root.render(page));
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(host.textContent).toContain("Submissions are closed");
    expect(host.querySelector("form, .pay-transfer, [type=submit]")).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
    await checkOriginal(key);
  });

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
      expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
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
      expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
      expect(host.querySelector('[type="submit"]:enabled')).toBeNull();
      expect(host.textContent).toMatch(/limit|up to 1 /i);
    },
  );
  it("warns before showing the receiver when half payment is enabled, even with full selected", async () => {
    await render({ ...shirt, allowHalfPayment: true });
    await reveal();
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

  it("shows the half-payment balance warning before checking the receiving account as well as after reveal", async () => {
    const writeText = clipboard();
    const p = { ...shirt, allowHalfPayment: true };
    await render(p);
    const before = host.querySelector("#pay-balance-note");
    expect(before).toBeTruthy();
    expect(before?.textContent).toMatch(/remaining balance.*another order/i);
    expect(host.querySelector(".pay-transfer")).toBeNull();
    const revealButton = host.querySelector(".pay-reveal");
    expect(revealButton).toBeTruthy();
    expect(before!.compareDocumentPosition(revealButton!) & 4).toBeTruthy();
    const finish = delayRead();
    await reveal();
    expect(host.querySelector(".pay-transfer")).toBeNull();
    const pending = host.querySelector("#pay-balance-note");
    expect(pending).toBeTruthy();
    expect(pending?.textContent).toMatch(/remaining balance.*another order/i);
    await act(async () => finish(receiverReply(p)));
    const after = host.querySelector("#pay-balance-note");
    expect(after).toBeTruthy();
    expect(after!.compareDocumentPosition(host.querySelector(".pay-transfer")!) & 4).toBeTruthy();
    await act(async () => host.querySelector<HTMLInputElement>('[value="half"]')!.click());
    expect(host.querySelector("#pay-paid-display")?.textContent).toContain("225.00");
    expect(host.querySelector("#pay-balance-note")).toBeTruthy();
    await reveal();
    const copyAmount = host.querySelector<HTMLButtonElement>('[aria-label^="Copy amount"]')!;
    await act(async () => copyAmount.click());
    expect(writeText).toHaveBeenCalledWith("225.00");
    expect(host.querySelector("#pay-paid-display")?.textContent).toContain("225.00");
  });

  it("shows review-only transfer wording and omits QR controls when reviewing an earlier attempt", async () => {
    const p = {
      ...shirt,
      methods: [
        {
          ...shirt.methods[0],
          qrUrl: "/review-qr.png",
          instructions: "Send payment now to complete your order.",
        },
      ],
    };
    await render(p);
    await fill();
    await submit();
    await reveal();
    expect(host.textContent).toContain("Review transfer details");
    expect(host.textContent).toContain(
      "Compare these details with the transfer you already sent. Do not send money again. If anything differs, stop and contact the council.",
    );
    expect(host.textContent).not.toContain("Before you send money");
    expect(host.textContent).not.toContain("Send payment now");
    const labels = [...host.querySelectorAll(".pay-to dt")].map((el) => el.textContent);
    expect(labels).toContain("Amount reviewed");
    expect(labels).not.toContain("Amount to send");
    expect(host.querySelector('[aria-label^="Copy amount"]')).toBeTruthy();
    expect(host.querySelector('[aria-label^="Copy number"]')).toBeTruthy();
    expect(host.querySelector(".pay-qr-disclosure")).toBeNull();
    expect(host.querySelector(".pay-qr img")).toBeNull();
  });

  it("grants a full 15-second display window after a slow reveal without extending expiry on recheck", async () => {
    const writeText = clipboard();
    const p = { ...shirt, methods: [{ ...shirt.methods[0], qrUrl: "/slow-qr.png" }] };
    await render(p);
    const finish = delayRead();
    await reveal();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8_000);
    });
    expect(transfer()).toBeNull();
    expect(request.mock.calls[0][1].signal.aborted).toBe(false);
    await act(async () => finish(receiverReply(p)));
    expect(transfer()).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(transfer()).toBeTruthy();
    const copy = host.querySelector<HTMLButtonElement>('[aria-label^="Copy number"]')!;
    await act(async () => copy.click());
    expect(writeText).toHaveBeenCalledWith(p.methods[0].accountNumber);
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => {
      vi.advanceTimersByTime(4_000);
    });
    expect(transfer()).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(transfer()).toBeNull();
    expect(host.textContent).toMatch(/expired/i);
  });

  it("reveals method B digits, copied number and QR URL when switching from delayed method A", async () => {
    const writeText = clipboard();
    const methodA = {
      ...shirt.methods[0],
      id: "gcash",
      kind: "gcash" as const,
      label: "GCash",
      accountName: "Council Account A",
      accountNumber: "09171112222",
      instructions: "Use account A",
      qrUrl: "/qr-method-a.png",
    };
    const methodB = {
      ...shirt.methods[0],
      id: "maya",
      kind: "maya" as const,
      label: "Maya",
      accountName: "Council Account B",
      accountNumber: "09189998888",
      instructions: "Use account B",
      qrUrl: "/qr-method-b.png",
    };
    const p = { ...shirt, methods: [methodA, methodB] };
    await render(p);
    const finishA = delayRead();
    await reveal();
    await act(async () => host.querySelector<HTMLInputElement>('[value="maya"]')!.click());
    request.mockImplementation(async (url: unknown) => {
      if (String(url).includes("method=maya")) return receiverReply({ ...p, methods: [methodB] });
      throw new Error(`Unexpected receiver URL: ${String(url)}`);
    });
    await reveal();
    expect(String(request.mock.calls[1]?.[0])).toContain("method=maya");
    expect(host.querySelector(".pay-to-number")?.textContent).toBe("0918 999 8888");
    expect(host.textContent).toContain("Council Account B");
    expect(host.textContent).not.toContain("0917 111 2222");
    expect(host.textContent).not.toContain("Council Account A");
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label^="Copy number"]')!.click(),
    );
    expect(String(request.mock.calls[2]?.[0])).toContain("method=maya");
    expect(writeText).toHaveBeenCalledWith("09189998888");
    await showQr();
    expect(host.querySelector(".pay-qr img")?.getAttribute("src")).toBe("/qr-method-b.png");
    await act(async () => finishA(receiverReply({ ...p, methods: [methodA] })));
    expect(host.querySelector(".pay-to-number")?.textContent).toBe("0918 999 8888");
    expect(host.textContent).toContain("Council Account B");
    expect(host.querySelector(".pay-qr img")?.getAttribute("src")).toBe("/qr-method-b.png");
    expect(host.textContent).not.toContain("0917 111 2222");
    expect(host.textContent).not.toContain("Council Account A");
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
    expect(host.querySelector(".pay-reveal, .pay-transfer")).toBeNull();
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
    await reveal();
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
    identity: { studentId: "SYN-1", name: "Synthetic", program: "BSIT", year: "3" },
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
