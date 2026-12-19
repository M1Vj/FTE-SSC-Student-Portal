import { describe, expect, it } from "vitest";
import { paymentFixtures } from "../src/domain/payments-fixture";
import {
  isOpen,
  MAX_PROOF_BYTES,
  parsePayable,
  pesosToCents,
  prepareSubmission,
  publicSubmission,
  submissionsCsv,
  transitionSubmission,
  validateProof,
  filterSubmissions,
  summarizePayments,
  parseSubmissionFilters,
  type PaymentSubmission,
} from "../src/domain/payments";

const payable = () => paymentFixtures()[0];
const input = () => ({
  identity: {
    studentId: "2026-12345",
    name: "Synthetic Student",
    program: "BSIT",
    year: "3",
    section: "A",
  },
  extras: {},
  lines: [{ variantId: "L-Polo", quantity: 2 }],
  methodId: "gcash",
  transactionReference: "TEST-REFERENCE",
  paidCents: 90000,
  consent: true,
  website: "",
});
const submission = (): PaymentSubmission => ({
  ...prepareSubmission(payable(), input(), []),
  id: "test",
  reference: "PAY-ABCDEF-123456-ABCDEF-123456",
  proofPath: "private/proof.png",
  audit: [],
});

describe("payments acceptance and validation", () => {
  it("requires an approved basis, recipients and full-notice link before opening", () => {
    for (const patch of [
      { privacyApproved: false },
      { privacyBasisNotice: "" },
      { privacyRecipients: "" },
      { privacyNoticeUrl: "" },
    ])
      expect(() => parsePayable({ ...payable(), ...patch })).toThrow();
  });
  it("refuses submission against a changed notice version", () => {
    expect(() => prepareSubmission(payable(), { ...input(), payableVersion: 0 }, [])).toThrow(
      "privacy notice changed",
    );
  });
  it("records the shown notice immutably and distinguishes cash attestation and notice acknowledgement", () => {
    const p = payable();
    const online = prepareSubmission(p, input(), []);
    expect(online.privacyEvidence?.action).toBe("payer_consent");
    const original = online.privacyEvidence?.paragraphs.join(" ");
    p.retentionNotice = "Updated policy";
    expect(online.privacyEvidence?.paragraphs.join(" ")).toBe(original);
    const cash = prepareSubmission(
      { ...p, privacyBasis: "notice" },
      { ...input(), methodId: "cash" },
      [],
      true,
    );
    expect(cash.privacyEvidence?.action).toBe("officer_attested_notice");
    expect(cash.privacyEvidence?.payableVersion).toBe(p.version);
  });
  it("filters literal search, payment status and fulfilment together", () => {
    const s = {
      ...submission(),
      paymentStatus: "verified" as const,
      fulfilmentStatus: "ready" as const,
    };
    expect(
      filterSubmissions([s, submission()], {
        query: "synthetic",
        status: "verified",
        fulfilment: "ready",
      }),
    ).toEqual([s]);
    expect(filterSubmissions([s], { query: "%", status: "", fulfilment: "" })).toEqual([]);
    expect(parseSubmissionFilters(new URLSearchParams("page=2&status=pending"))).toEqual({
      query: "",
      status: "pending",
      fulfilment: "",
      email: "",
      page: 2,
    });
  });
  it("keeps order values distinct from overpaid receipts and excludes terminal statuses", () => {
    const verified = { ...submission(), paymentStatus: "verified" as const, paidCents: 95000 };
    const result = summarizePayments([
      submission(),
      verified,
      { ...submission(), paymentStatus: "refunded" },
    ]);
    expect(result).toEqual([
      {
        payableId: verified.payableId,
        submittedCents: 180000,
        verifiedCents: 90000,
        pendingCount: 1,
        toClaimCount: 1,
        claimedCount: 0,
      },
    ]);
  });
  it("Scenario: variant shirt is priced at 900 pesos by the server", () => {
    const s = prepareSubmission(
      payable(),
      {
        ...input(),
        totalCents: 1,
        lines: [{ variantId: "L-Polo", quantity: 2, unitCents: 1, totalCents: 1 }],
      },
      [],
    );
    expect(s.totalCents).toBe(90000);
    expect(s.paymentStatus).toBe("pending");
    expect(s.lines[0].unitCents).toBe(45000);
  });
  it("Scenario: unknown variants are refused", () => {
    expect(() =>
      prepareSubmission(
        payable(),
        { ...input(), lines: [{ variantId: "unknown", quantity: 1 }] },
        [],
      ),
    ).toThrow("Unknown variant");
  });
  it("Scenario: closed and out-of-stock payables refuse submissions", () => {
    const p = payable();
    p.closesAt = "2020-01-01T00:00:00Z";
    expect(() => prepareSubmission(p, input(), [])).toThrow("not open");
    p.closesAt = "";
    p.variants.find((v) => v.id === "L-Polo")!.stock = 0;
    expect(() => prepareSubmission(p, input(), [])).toThrow("not enough stock");
  });
  it("Scenario: invalid and oversized uploads are rejected", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "application/pdf"])
      expect(() => validateProof(type, new TextEncoder().encode("forged proof"))).toThrow(
        "matching",
      );
    expect(() => validateProof("image/svg+xml", new Uint8Array([1]))).toThrow("PNG");
    expect(() => validateProof("image/png", new Uint8Array(MAX_PROOF_BYTES + 1))).toThrow("4 MiB");
    expect(() => validateProof("image/png", new Uint8Array([37, 80, 68, 70, 45]))).toThrow(
      "matching",
    );
    expect(validateProof("image/png", new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(
      "png",
    );
    expect(validateProof("image/jpeg", new Uint8Array([255, 216, 255]))).toBe("jpg");
    expect(validateProof("application/pdf", new Uint8Array([37, 80, 68, 70, 45]))).toBe("pdf");
  });
  it("Scenario: status lookup projection masks identity and omits private details", () => {
    const result = publicSubmission(submission());
    expect(result.name).toBe("S***");
    expect(result.studentId).toBe("2***");
    expect(result).not.toHaveProperty("identity");
    expect(result).not.toHaveProperty("proofPath");
    expect(result).not.toHaveProperty("transactionReference");
    expect(result).not.toHaveProperty("audit");
  });
  it("Scenario: officer verifies and fulfils with officer/time audit", () => {
    let s = submission();
    s = transitionSubmission(
      s,
      { version: 1, action: "verified" },
      "officer@example.invalid",
      1000,
    );
    expect(s.paymentStatus).toBe("verified");
    expect(s.audit[0]).toMatchObject({
      actor: "officer@example.invalid",
      at: "1970-01-01T00:00:01.000Z",
    });
    s = transitionSubmission(s, { version: 2, action: "ready" }, "officer");
    s = transitionSubmission(s, { version: 3, action: "claimed" }, "officer");
    expect(s.fulfilmentStatus).toBe("claimed");
    expect(() =>
      transitionSubmission(s, { version: 4, action: "refunded", reason: "Returned" }, "officer"),
    ).toThrow("reconciliation");
  });
  it("Scenario: manual cash entry is verified and requires receipt", () => {
    expect(() =>
      prepareSubmission(
        payable(),
        { ...input(), methodId: "cash", transactionReference: "" },
        [],
        true,
      ),
    ).toThrow("required");
    const s = prepareSubmission(
      payable(),
      { ...input(), methodId: "cash", transactionReference: "OR-123" },
      [],
      true,
    );
    expect(s.paymentStatus).toBe("verified");
    expect(s.method.kind).toBe("cash");
    expect(() => prepareSubmission(payable(), { ...input(), methodId: "cash" }, [])).toThrow(
      "officer",
    );
  });
  it("only open entries inside their date window accept submissions", () => {
    for (const status of ["draft", "closed", "archived"] as const)
      expect(isOpen({ ...payable(), status })).toBe(false);
    expect(isOpen({ ...payable(), opensAt: "2099-01-01T00:00:00Z" })).toBe(false);
    expect(isOpen({ ...payable(), closesAt: new Date(1000).toISOString() }, 1000)).toBe(false);
  });
  it("reserves stock and student limits across pending claims", () => {
    const s = submission(),
      p = payable();
    p.perPayerLimit = 3;
    expect(() => prepareSubmission(p, { ...input(), transactionReference: "NEW" }, [s])).toThrow(
      "pending submission",
    );
    p.perPayerLimit = 10;
    p.variants.find((v) => v.id === "L-Polo")!.stock = 3;
    expect(() =>
      prepareSubmission(
        p,
        {
          ...input(),
          identity: { ...input().identity, studentId: "OTHER" },
          transactionReference: "NEW",
        },
        [s],
      ),
    ).toThrow("stock");
    expect(
      prepareSubmission(p, { ...input(), transactionReference: "NEW" }, [
        { ...s, paymentStatus: "rejected" },
      ]).quantity,
    ).toBe(2);
  });
  it("rejects duplicates, fractional quantities, underpayment and absent consent", () => {
    expect(() =>
      prepareSubmission(payable(), input(), [{ ...submission(), paymentStatus: "verified" }]),
    ).toThrow("already recorded");
    expect(() =>
      prepareSubmission(
        payable(),
        { ...input(), lines: [{ variantId: "L-Polo", quantity: 1.5 }] },
        [],
      ),
    ).toThrow();
    expect(() => prepareSubmission(payable(), { ...input(), paidCents: 1 }, [])).toThrow();
    expect(() => prepareSubmission(payable(), { ...input(), consent: false }, [])).toThrow(
      "consent",
    );
    expect(() => prepareSubmission(payable(), { ...input(), website: "bot" }, [])).toThrow();
    expect(() =>
      prepareSubmission(payable(), { ...input(), lines: [input().lines[0], input().lines[0]] }, []),
    ).toThrow("duplicate");
  });
  it("supports fixed pricing and contribution minimums", () => {
    const p = { ...payable(), pricing: "fixed" as const, priceCents: 10000 };
    expect(prepareSubmission(p, input(), []).totalCents).toBe(20000);
    p.pricing = "fixed";
    const contribution = { ...p, pricing: "contribution" as const, minimumCents: 5000 };
    expect(() =>
      prepareSubmission(
        contribution,
        { ...input(), lines: [{ quantity: 1, unitCents: 4999 }] },
        [],
      ),
    ).toThrow();
    expect(
      prepareSubmission(
        contribution,
        { ...input(), lines: [{ quantity: 2, unitCents: 12000 }] },
        [],
      ).totalCents,
    ).toBe(24000);
  });
  it("validates custom fields and discards unconfigured personal data", () => {
    const p = payable();
    p.extraFields = [
      { id: "campus", label: "Campus", type: "select", required: true, options: ["Main"] },
      { id: "agree", label: "Sizing confirmed", type: "checkbox", required: true, options: [] },
    ];
    expect(() => prepareSubmission(p, input(), [])).toThrow();
    const s = prepareSubmission(
      p,
      {
        ...input(),
        extras: { campus: "Main", agree: true },
        identity: { ...input().identity, email: "ignored@example.invalid" },
      },
      [],
    );
    expect(s.identity).not.toHaveProperty("email");
    expect(s.extras.campus).toBe("Main");
  });
  it("rejects stale updates, skipped release, missing reasons and terminal transitions", () => {
    const s = submission();
    expect(() => transitionSubmission(s, { version: 0, action: "verified" }, "officer")).toThrow(
      "changed",
    );
    expect(() => transitionSubmission(s, { version: 1, action: "ready" }, "officer")).toThrow(
      "Verify",
    );
    expect(() => transitionSubmission(s, { version: 1, action: "rejected" }, "officer")).toThrow(
      "reason",
    );
    const rejected = transitionSubmission(
      s,
      { version: 1, action: "rejected", reason: "Wrong receipt" },
      "officer",
    );
    expect(() =>
      transitionSubmission(rejected, { version: 2, action: "verified" }, "officer"),
    ).toThrow("not allowed");
  });
  it("validates payable configuration and consent notice", () => {
    expect(parsePayable(payable()).title).toBe("Org Shirt");
    for (const patch of [
      { slug: "status" },
      { priceCents: -1 },
      { privacyContact: "" },
      { identityFields: [] },
      { coverUrl: "javascript:alert(1)" },
      { closesAt: "invalid" },
    ])
      expect(() => parsePayable({ ...payable(), ...patch })).toThrow();
  });
  it("parses decimal pesos exactly and neutralizes CSV formula cells", () => {
    expect(pesosToCents("450.01")).toBe(45001);
    expect(() => pesosToCents("1.001")).toThrow();
    const s = submission();
    s.identity.name = ' =HYPERLINK("evil")';
    expect(submissionsCsv([s])).toContain("' =HYPERLINK");
    for (const prefix of ["=", "+", "-", "@", "  =", "\n+"]) {
      s.identity.name = `${prefix}HYPERLINK(...)`;
      expect(submissionsCsv([s])).toContain(`"'${prefix}HYPERLINK(...)"`);
    }
  });
});
