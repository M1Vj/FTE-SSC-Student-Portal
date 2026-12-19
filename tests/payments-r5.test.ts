import { describe, expect, it } from "vitest";
import { paymentFixtures } from "../src/domain/payments-fixture";
import {
  prepareSubmission,
  reserves,
  submissionsCsv,
  type PaymentSubmission,
  parsePayable,
  pesosToCents,
} from "../src/domain/payments";

const payable = () => paymentFixtures()[0];
const input = () => ({
  identity: { studentId: "TEST-01", name: "Synthetic", program: "BSIT", year: "3", section: "A" },
  extras: {},
  lines: [{ variantId: "L-Polo", quantity: 1 }],
  methodId: "gcash",
  transactionReference: "00001234567890123456",
  paidCents: 45000,
  consent: true,
});
const submission = (): PaymentSubmission => ({
  ...prepareSubmission(payable(), input(), [], false, 0),
  id: "test",
  reference: "PAY-0000-0001",
  proofPath: "proof",
  audit: [],
});
describe("R5 permanent holds and ledger", () => {
  it("pins cumulative student boundaries and ignores other payables, students and terminal records", () => {
    const p = payable();
    p.perPayerLimit = 3;
    const existing = { ...submission(), paymentStatus: "verified" as const, quantity: 2 };
    expect(
      prepareSubmission(p, { ...input(), transactionReference: "NEW" }, [existing]).quantity,
    ).toBe(1);
    expect(() =>
      prepareSubmission(
        p,
        { ...input(), lines: [{ variantId: "L-Polo", quantity: 2 }], paidCents: 90000 },
        [existing],
      ),
    ).toThrow("quantity limit");
    p.perPayerLimit = 1;
    for (const old of [
      { ...existing, payableId: crypto.randomUUID() },
      { ...existing, identity: { ...existing.identity, studentId: "OTHER" } },
      ...(["rejected", "cancelled", "refunded"] as const).map((paymentStatus) => ({
        ...existing,
        paymentStatus,
      })),
    ])
      expect(
        prepareSubmission(p, { ...input(), transactionReference: "NEW" }, [old]).quantity,
      ).toBe(1);
  });
  it("pins stock remaining, variant isolation and unlimited stock", () => {
    const p = payable();
    p.variants.find((v) => v.id === "L-Polo")!.stock = 2;
    const old = {
      ...submission(),
      identity: { studentId: "OTHER" },
      paymentStatus: "verified" as const,
    };
    expect(prepareSubmission(p, { ...input(), transactionReference: "NEW" }, [old]).quantity).toBe(
      1,
    );
    expect(() =>
      prepareSubmission(
        p,
        {
          ...input(),
          transactionReference: "NEW",
          lines: [{ variantId: "L-Polo", quantity: 2 }],
          paidCents: 90000,
        },
        [old],
      ),
    ).toThrow("stock");
    p.variants.find((v) => v.id === "L-Polo")!.stock = 1;
    expect(
      prepareSubmission(p, { ...input(), transactionReference: "NEW" }, [
        { ...old, lines: [{ ...old.lines[0], variantId: p.variants[0].id }] },
      ]).quantity,
    ).toBe(1);
    p.variants.find((v) => v.id === "L-Polo")!.stock = 0;
    expect(() => prepareSubmission(p, input(), [])).toThrow("stock");
    p.variants.find((v) => v.id === "L-Polo")!.stock = null;
    expect(prepareSubmission(p, { ...input(), transactionReference: "NEW" }, [old]).quantity).toBe(
      1,
    );
  });
  it("accepts the exact contribution minimum and distinguishes overpayment", () => {
    const p = { ...payable(), pricing: "contribution" as const, minimumCents: 5000 };
    const s = prepareSubmission(
      p,
      { ...input(), lines: [{ quantity: 1, unitCents: 5000 }], paidCents: 6000 },
      [],
    );
    expect(s.totalCents).toBe(5000);
    expect(s.paidCents).toBe(6000);
    expect(() =>
      prepareSubmission(p, { ...input(), lines: [{ quantity: 1, unitCents: 4999 }] }, []),
    ).toThrow("Minimum contribution");
  });
  it("pins aggregate basket limits at and above their boundary", () => {
    const p = payable();
    p.maxQuantity = 3;
    const lines = [
      { variantId: p.variants[0].id, quantity: 2 },
      { variantId: p.variants.at(-1)!.id, quantity: 1 },
    ];
    expect(prepareSubmission(p, { ...input(), lines, paidCents: 1000000 }, []).quantity).toBe(3);
    expect(() =>
      prepareSubmission(
        p,
        { ...input(), lines: [lines[0], { ...lines[1], quantity: 2 }], paidCents: 1000000 },
        [],
      ),
    ).toThrow("per-order limit");
  });
  it("pins configured variant identity and stock validation", () => {
    const p = payable();
    for (const variants of [
      [p.variants[0], p.variants[0]],
      [{ ...p.variants[0], stock: -1 }],
      [{ ...p.variants[0], stock: 0.5 }],
      [{ ...p.variants[0], options: ["invalid"] }],
      [{ ...p.variants[0], priceCents: 0 }],
    ])
      expect(() => parsePayable({ ...p, variants })).toThrow();
    expect(parsePayable({ ...p, variants: [p.variants[0]] }).variants).toHaveLength(1);
  });
  it.each([
    ["0.01", 1],
    ["1.2", 120],
    ["0001.20", 120],
    ["1000000", 100000000],
    ["0", 0],
  ] as const)("converts %s without losing cents", (value, cents) =>
    expect(pesosToCents(value)).toBe(cents),
  );
  it.each(["1e3", "-1", "NaN", "Infinity", "1000000.01", "1.001"])(
    "rejects money grammar or cap %s",
    (value) => expect(() => pesosToCents(value)).toThrow(),
  );
  it("Given a pending claim, when years pass, then stock stays reserved", () => {
    expect(reserves(submission())).toBe(true);
    const p = payable();
    p.variants.find((v) => v.id === "L-Polo")!.stock = 1;
    expect(() =>
      prepareSubmission(p, { ...input(), identity: { ...input().identity, studentId: "OTHER" } }, [
        submission(),
      ]),
    ).toThrow(/stock/);
  });
  it("Given spare allowance, a second normalized pending student claim points to status", () => {
    expect(() =>
      prepareSubmission(
        payable(),
        {
          ...input(),
          identity: { ...input().identity, studentId: " test-01 " },
          transactionReference: "NEW",
        },
        [submission()],
      ),
    ).toThrow("/pay/status");
  });
  it("Given a rejected reference, then a legitimate claim can reuse it while verified references stay protected", () => {
    expect(
      prepareSubmission(payable(), input(), [{ ...submission(), paymentStatus: "rejected" }])
        .quantity,
    ).toBe(1);
    expect(() =>
      prepareSubmission(payable(), input(), [{ ...submission(), paymentStatus: "verified" }]),
    ).toThrow("already recorded");
  });
  it("Given a refunded record, CSV preserves its verifier, last action, class and literal identifiers", () => {
    const s = submission();
    s.paymentStatus = "refunded";
    s.audit = [
      { action: "verified", actor: "reviewer", at: "2026-10-01T00:00:00Z", reason: "" },
      { action: "refunded", actor: "treasurer", at: "2026-10-02T00:00:00Z", reason: " =unsafe" },
    ];
    const csv = submissionsCsv([s]);
    for (const value of [
      "Verified at UTC",
      "Verified by",
      "Last action reason",
      "Program",
      "Year",
      "Order value PHP",
      "Reported / recorded amount PHP",
      "Method kind",
      '"reviewer"',
      '"treasurer"',
      '"BSIT"',
      '"00001234567890123456"',
      '"\' =unsafe"',
    ])
      expect(csv).toContain(value);
    expect(csv).not.toContain('"Section"');
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });
  it("Given mixed forged prices, server stores each line's actual price", () => {
    const p = payable();
    const a = p.variants[0],
      b = p.variants.at(-1)!;
    const result = prepareSubmission(
      p,
      {
        ...input(),
        lines: [
          { variantId: a.id, quantity: 2, unitCents: 1 },
          { variantId: b.id, quantity: 1, unitCents: 1 },
        ],
        paidCents: 100_000_000,
      },
      [],
    );
    expect(result.lines.map((l) => l.unitCents)).toEqual([a.priceCents, b.priceCents]);
    expect(result.totalCents).toBe(a.priceCents * 2 + b.priceCents);
    expect(result.quantity).toBe(3);
  });
  it.each(["pending", "verified", "rejected", "cancelled", "refunded"] as const)(
    "stock reservation for %s follows financial state regardless of claim state",
    (status) => {
      expect(
        reserves({ ...submission(), paymentStatus: status, fulfilmentStatus: "claimed" }),
      ).toBe(["pending", "verified"].includes(status));
    },
  );
  it.each(["fixed", "variants", "contribution"] as const)(
    "accepts the exact money cap and refuses multiplication over it for %s",
    (pricing) => {
      const p = payable();
      p.pricing = pricing;
      p.priceCents = 100_000_000;
      p.variants[0].priceCents = 100_000_000;
      const lines = [{ variantId: p.variants[0].id, quantity: 1, unitCents: 100_000_000 }];
      expect(
        prepareSubmission(p, { ...input(), lines, paidCents: 100_000_000 }, []).totalCents,
      ).toBe(100_000_000);
      expect(() =>
        prepareSubmission(
          p,
          { ...input(), lines: [{ ...lines[0], quantity: 2 }], paidCents: 100_000_000 },
          [],
        ),
      ).toThrow("supported limit");
    },
  );
  it.each([NaN, Infinity, 45000.5, "45000", -1, 100_000_001])(
    "refuses invalid paid cents %s",
    (paidCents) => {
      expect(() => prepareSubmission(payable(), { ...input(), paidCents }, [])).toThrow();
    },
  );
});
