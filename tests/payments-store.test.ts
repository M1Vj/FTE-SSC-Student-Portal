import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  return { ...actual, randomBytes: vi.fn(actual.randomBytes) };
});
import { randomBytes } from "node:crypto";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
import {
  getPayable,
  listPayables,
  listSubmissions,
  lookupSubmission,
  remainingVariantStock,
  paymentBackend,
  paymentReference,
  readProof,
  removeProof,
  savePayable,
  saveProof,
  submitPayment,
  updateSubmission,
  staleHolds,
  releaseStaleHolds,
  submissionPage,
  proofInventory,
} from "../src/server/payments/store";
import { paymentFixtures } from "../src/domain/payments-fixture";

const details = () => ({
  identity: {
    studentId: "2026-77777",
    name: "Test Payer",
    program: "BSIT",
    year: "3",
    section: "A",
  },
  extras: {},
  lines: [{ variantId: "L-Polo", quantity: 2 }],
  methodId: "gcash",
  transactionReference: crypto.randomUUID(),
  paidCents: 90000,
  consent: true,
});
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  vi.mocked(randomBytes).mockClear();
});
describe("local payments store", () => {
  it("counts pending and verified holds in remaining stock and releases cancelled holds", async () => {
    const p = paymentFixtures()[0];
    const stock = await remainingVariantStock(p);
    const pending = await submitPayment(p.id, details(), "proof");
    expect(await remainingVariantStock(p)).toEqual({ ...stock, "L-Polo": stock["L-Polo"] - 2 });
    const verified = await updateSubmission(
      pending.id,
      { version: 1, action: "verified", historyChecked: true },
      "officer",
    );
    expect(await remainingVariantStock(p)).toEqual({ ...stock, "L-Polo": stock["L-Polo"] - 2 });
    await updateSubmission(
      verified.id,
      { version: 2, action: "cancelled", reason: "Synthetic cancellation" },
      "officer",
    );
    expect(await remainingVariantStock(p)).toEqual(stock);
  });
  it("refuses a submission if an officer closes the payable during its read", async () => {
    const p = paymentFixtures()[0];
    const submitting = submitPayment(p.id, { ...details(), payableVersion: p.version }, "proof");
    const closed = await savePayable({ ...p, status: "closed" }, "officer");
    expect(closed.version).toBe(p.version + 1);
    await expect(submitting).rejects.toThrow("changed");
    await expect(submitting).rejects.toMatchObject({
      status: 409,
      code: "payment_details_unavailable",
    });
    expect(await listSubmissions(p.id)).toHaveLength(0);
  });
  it("verifies an old paid claim without any time-based loss of its item", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-01T00:00:00Z"));
      const p = await savePayable(
        {
          ...paymentFixtures()[0],
          variants: paymentFixtures()[0].variants.map((v) => ({ ...v, stock: 2 })),
        },
        "officer",
      );
      const s = await submitPayment(p.id, details(), "paid-proof");
      vi.advanceTimersByTime(20 * 86400000);
      expect(
        (
          await updateSubmission(
            s.id,
            { version: 1, action: "verified", historyChecked: true },
            "officer",
          )
        ).paymentStatus,
      ).toBe("verified");
      expect((await listSubmissions())[0].proofPath).toBe("paid-proof");
    } finally {
      vi.useRealTimers();
    }
  });
  it("rejects a whole stale-release batch if any selected version changed", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-01T00:00:00Z"));
      const p = paymentFixtures()[0];
      const a = await submitPayment(p.id, details(), "a");
      const b = await submitPayment(
        p.id,
        { ...details(), identity: { ...details().identity, studentId: "OTHER" } },
        "b",
      );
      vi.advanceTimersByTime(4 * 86400000);
      await expect(
        releaseStaleHolds(
          p.id,
          3,
          [
            { id: a.id, version: 1 },
            { id: b.id, version: 99 },
          ],
          "No matching receipt",
          "officer",
        ),
      ).rejects.toThrow("changed");
      expect((await listSubmissions()).map((s) => s.paymentStatus)).toEqual(["pending", "pending"]);
      await expect(
        releaseStaleHolds(p.id, 0, [{ id: a.id, version: 1 }], "No matching receipt", "officer"),
      ).rejects.toThrow("whole number");
    } finally {
      vi.useRealTimers();
    }
  });
  it("keeps filtered 51-row exports complete across bounded pages", async () => {
    const p = await savePayable(
      { ...paymentFixtures()[0], pricing: "fixed", priceCents: 100, perPayerLimit: 10 },
      "officer",
    );
    for (let i = 0; i < 53; i++)
      await submitPayment(
        p.id,
        {
          ...details(),
          identity: {
            ...details().identity,
            studentId: `BATCH-${i}`,
            name: i < 51 ? "Batch match" : "Excluded",
          },
          methodId: "cash",
        },
        "",
        "officer",
      );
    const filters = {
      query: "Batch match",
      status: "verified",
      fulfilment: "not_released",
      page: 1,
    };
    const first = await submissionPage(p.id, filters),
      second = await submissionPage(p.id, { ...filters, page: 2 });
    expect(first.total).toBe(51);
    expect(first.submissions).toHaveLength(50);
    expect(second.submissions).toHaveLength(1);
    const exported = await listSubmissions(p.id, filters);
    expect(new Set(exported.map((s) => s.id))).toEqual(
      new Set([...first.submissions, ...second.submissions].map((s) => s.id)),
    );
  });
  it("retains proof evidence referenced by any status when preparing an orphan inventory", async () => {
    const p = paymentFixtures()[0];
    const referenced = await saveProof(new Uint8Array([1]), "image/png", "png");
    const orphan = await saveProof(new Uint8Array([2]), "image/png", "png");
    const s = await submitPayment(p.id, details(), referenced);
    await updateSubmission(
      s.id,
      { version: 1, action: "rejected", reason: "Synthetic rejected claim" },
      "officer",
    );
    expect(await proofInventory()).toEqual({
      complete: true,
      scanned: 2,
      unreferencedCount: 1,
      unreferenced: [{ path: orphan, review_eligible: false }],
    });
    expect(await readProof(referenced)).not.toBeNull();
    expect(await readProof(orphan)).not.toBeNull();
  });
  it("never admits a production sandbox", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => paymentBackend()).toThrow("unavailable");
  });
  it("creates high-entropy reference codes", () => {
    const refs = Array.from({ length: 100 }, paymentReference);
    expect(new Set(refs).size).toBe(100);
    for (const ref of refs)
      expect(ref).toMatch(/^PAY-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(randomBytes).toHaveBeenCalledWith(5);
  });
  it("retries a reference collision without storing a duplicate", async () => {
    const p = paymentFixtures()[0];
    vi.mocked(randomBytes).mockReturnValueOnce(Buffer.alloc(5) as never);
    const first = await submitPayment(p.id, details(), "proof");
    vi.mocked(randomBytes)
      .mockReturnValueOnce(Buffer.alloc(5) as never)
      .mockReturnValueOnce(Buffer.alloc(5, 255) as never);
    const second = await submitPayment(
      p.id,
      { ...details(), identity: { ...details().identity, studentId: "SECOND" } },
      "proof",
    );
    expect(first.reference).toBe("PAY-0000-0000");
    expect(second.reference).toBe("PAY-ZZZZ-ZZZZ");
    expect(await listSubmissions()).toHaveLength(2);
  });
  it("stores, looks up, verifies and fulfils a submission", async () => {
    const p = paymentFixtures()[0];
    const s = await submitPayment(p.id, details(), "private/proof.png");
    expect(s.totalCents).toBe(90000);
    expect((await lookupSubmission(s.reference.toLowerCase(), "2026-77777"))?.id).toBe(s.id);
    expect(
      (await lookupSubmission(s.reference.toLowerCase().replaceAll("-", ""), "2026-77777"))?.id,
    ).toBe(s.id);
    expect(await lookupSubmission(s.reference, "wrong")).toBeNull();
    expect(await lookupSubmission("PAY-UNKNOWN", "2026-77777")).toBeNull();
    const verified = await updateSubmission(
      s.id,
      { version: 1, action: "verified", historyChecked: true },
      "officer",
    );
    expect(verified.audit.at(-1)?.actor).toBe("officer");
    expect(
      (await listSubmissions())
        .filter((s) => s.paymentStatus === "verified")
        .reduce((n, s) => n + s.totalCents, 0),
    ).toBe(90000);
    await expect(
      updateSubmission(s.id, { version: 1, action: "verified", historyChecked: true }, "officer"),
    ).rejects.toThrow("changed");
  });
  it("serializes competing sandbox reservations and leaves refusals unstored", async () => {
    let p = paymentFixtures()[0];
    p.variants.find((v) => v.id === "L-Polo")!.stock = 1;
    p = await savePayable(p, "officer");
    const results = await Promise.allSettled([
      submitPayment(p.id, { ...details(), lines: [{ variantId: "L-Polo", quantity: 1 }] }, "proof"),
      submitPayment(p.id, { ...details(), lines: [{ variantId: "L-Polo", quantity: 1 }] }, "proof"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await listSubmissions()).toHaveLength(1);
    await expect(savePayable({ ...p, version: 1 }, "officer")).rejects.toThrow("changed");
  });
  it("keeps old pending holds until an officer releases selected stale claims with an audit", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-23T00:00:00Z"));
      let p = paymentFixtures()[0];
      p.variants.find((v) => v.id === "L-Polo")!.stock = 2;
      p = await savePayable(p, "officer");
      const stale = await submitPayment(p.id, details(), "proof-kept");
      vi.advanceTimersByTime(10 * 86400000);
      await expect(
        submitPayment(
          p.id,
          { ...details(), identity: { ...details().identity, studentId: "OTHER" } },
          "new-proof",
        ),
      ).rejects.toThrow("stock");
      await expect(submitPayment(p.id, details(), "new-proof")).rejects.toThrow("/pay/status");
      const candidates = await staleHolds(p.id, 3);
      expect(candidates.map((s) => s.id)).toEqual([stale.id]);
      await expect(
        releaseStaleHolds(
          p.id,
          3,
          [{ id: stale.id, version: 2 }],
          "No matching receipt after contact",
          "officer",
        ),
      ).rejects.toThrow("changed");
      expect((await listSubmissions())[0].paymentStatus).toBe("pending");
      expect(
        await releaseStaleHolds(
          p.id,
          3,
          [{ id: stale.id, version: 1 }],
          "No matching receipt after contact",
          "officer",
        ),
      ).toEqual({ released: 1 });
      expect((await listSubmissions())[0].audit.at(-1)).toMatchObject({
        actor: "officer",
        action: "rejected",
        reason: "Stale hold released by officer: No matching receipt after contact",
      });
      const fresh = await submitPayment(
        p.id,
        { ...details(), identity: { ...details().identity, studentId: "OTHER" } },
        "new-proof",
      );
      await expect(
        updateSubmission(
          stale.id,
          { version: 1, action: "verified", historyChecked: true },
          "officer",
        ),
      ).rejects.toThrow("changed");
      expect(await listSubmissions()).toHaveLength(2);
      expect((await listSubmissions()).find((s) => s.id === stale.id)?.proofPath).toBe(
        "proof-kept",
      );
      expect(
        (
          await updateSubmission(
            fresh.id,
            { version: 1, action: "verified", historyChecked: true },
            "officer",
          )
        ).paymentStatus,
      ).toBe("verified");
    } finally {
      vi.useRealTimers();
    }
  });
  it("stores only one order for concurrent double-submit and replay", async () => {
    const p = paymentFixtures()[0],
      input = details();
    const results = await Promise.allSettled([
      submitPayment(p.id, input, "proof"),
      submitPayment(p.id, input, "proof"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(submitPayment(p.id, input, "proof")).rejects.toThrow("/pay/status");
    expect(await listSubmissions()).toHaveLength(1);
  });
  it("refuses closed, missing and proof-less public orders", async () => {
    const p = paymentFixtures()[0];
    await savePayable({ ...p, status: "closed" }, "officer");
    await expect(submitPayment(p.id, details(), "proof")).rejects.toThrow("not open");
    await expect(submitPayment(crypto.randomUUID(), details(), "proof")).rejects.toThrow(
      "not found",
    );
    expect(await listSubmissions()).toHaveLength(0);
  });
  it("supports verified manual cash and proof lifecycle", async () => {
    const p = paymentFixtures()[0];
    const s = await submitPayment(
      p.id,
      { ...details(), methodId: "cash", transactionReference: "OR-999" },
      "",
      "officer",
    );
    expect(s.paymentStatus).toBe("verified");
    const path = await saveProof(new Uint8Array([1, 2]), "image/png", "png");
    expect((await readProof(path))?.bytes).toEqual(new Uint8Array([1, 2]));
    await removeProof(path);
    expect(await readProof(path)).toBeNull();
    expect(await readProof("../private")).toBeNull();
  });
  it("keeps existing order snapshots when configurations change", async () => {
    const p = paymentFixtures()[0],
      s = await submitPayment(p.id, details(), "proof");
    await savePayable({ ...p, title: "New title" }, "officer");
    expect((await getPayable(p.id))?.title).toBe("New title");
    expect((await listSubmissions())[0].payableTitle).toBe(s.payableTitle);
    expect(await listPayables()).toHaveLength(3);
  });
});
