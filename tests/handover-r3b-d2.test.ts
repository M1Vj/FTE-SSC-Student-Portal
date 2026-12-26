import { act, createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { OfficerReceipt, readOfficerReceipt } from "@/components/payments/receipt-view";

const id = "00000000-0000-4000-8000-000000000002";
const code = "PAY-AAAA-BBBB";
const receipt = {
  reference: code,
  payableTitle: "Fictional collection",
  paymentStatus: "Verified",
  paymentPlan: "full",
  totalCents: 5001,
  fullTotalCents: null,
  name: "F***",
  studentId: "S***",
  councilContact: "Council desk",
  fulfilmentStatus: null,
  lines: [{ label: "Contribution", quantity: 1, unitCents: 5001, totalCents: 5001 }],
  method: "GCash",
  validity: "VALID",
  verifiedAt: "2026-01-02T00:00:00Z",
  checkedAt: "2026-01-03T00:00:00Z",
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  {},
  { receipt: { ...receipt, reference: "PAY-CCCC-DDDD" } },
  { receipt: { ...receipt, paymentStatus: "Cancelled" } },
  { receipt: { ...receipt, studentId: "SYNTHETIC-UNMASKED" } },
  { receipt: { ...receipt, totalCents: 5000 } },
])("rejects an unusable successful officer response (%j)", async (body) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body)));
  await expect(readOfficerReceipt(id, code, new AbortController())).rejects.toThrow(/unavailable/);
});

it.each([
  receipt,
  { ...receipt, paymentPlan: "half", totalCents: 2501, fullTotalCents: 5001 },
  { ...receipt, paymentPlan: "half", totalCents: 2501 },
  { ...receipt, paymentStatus: "Cancelled", validity: "NOT VALID", verifiedAt: null },
])("preserves consistent records, including non-printable and half payments", async (value) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ receipt: value })));
  await expect(readOfficerReceipt(id, code, new AbortController())).resolves.toEqual(value);
});

it("stops a stalled response body and permits an independent read-only retry", async () => {
  vi.useFakeTimers();
  let finishBody: (body: unknown) => void = () => undefined;
  const json = vi.fn(
    () =>
      new Promise<unknown>((resolve) => {
        finishBody = resolve;
      }),
  );
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json })
    .mockResolvedValueOnce(Response.json({ receipt }));
  vi.stubGlobal("fetch", fetch);

  const first = new AbortController();
  const pending = readOfficerReceipt(id, code, first);
  const rejected = expect(pending).rejects.toThrow(/unavailable/);
  await vi.advanceTimersByTimeAsync(9999);
  expect(json).toHaveBeenCalledOnce();
  expect(first.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await rejected;
  expect(first.signal.aborted).toBe(true);

  const retry = new AbortController();
  await expect(readOfficerReceipt(id, code, retry)).resolves.toEqual(receipt);
  finishBody({ receipt });
  await expect(pending).rejects.toThrow(/unavailable/);
  const url = `/api/admin/payments/upgrade?submissionId=${id}`;
  expect(fetch.mock.calls).toEqual([
    [url, { cache: "no-store", signal: first.signal }],
    [url, { cache: "no-store", signal: retry.signal }],
  ]);
});

const jsdom = process.env.FTE_JSDOM_MODULE;
it.skipIf(!jsdom).each([false, true])(
  "keeps focus on a retry through loading and failure, respecting navigation away (%s)",
  async (leave) => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdom!);
    const win = new JSDOM("<!doctype html><body><button>Elsewhere</button><main></main></body>", {
      url: "https://example.invalid/",
    }).window;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { createRoot } = await import("react-dom/client");
    const host = document.querySelector("main")!;
    const root = createRoot(host);
    let finish!: (value: Response) => void;
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({}))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(Response.json({ receipt }));
    vi.stubGlobal("fetch", fetch);
    try {
      await act(async () =>
        root.render(createElement(OfficerReceipt, { submissionId: id, expectedReference: code })),
      );
      const button = host.querySelector("button")!;
      button.focus();
      await act(async () => button.click());
      expect(document.activeElement).toBe(button);
      expect(host.textContent).toContain("Loading receipt");
      await act(async () => button.click());
      expect(fetch).toHaveBeenCalledTimes(2);
      await act(async () => finish(Response.json({})));
      expect(document.activeElement).toBe(button);
      expect(host.querySelector("[role=alert]")).toBeTruthy();
      await act(async () => {
        button.click();
        if (leave) document.querySelector("button")!.focus();
      });
      expect(document.activeElement).toBe(
        document.querySelector(leave ? "button" : "#pay-receipt-title"),
      );
    } finally {
      await act(async () => root.unmount());
      win.close();
    }
  },
);
