import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const store = vi.hoisted(() => ({
  getPayable: vi.fn(),
  saveProof: vi.fn(),
  removeProof: vi.fn(),
  submitPayment: vi.fn(),
  findRecoverableSubmission: vi.fn(),
}));
vi.mock("../src/server/payments/store", () => store);
vi.mock("../src/server/payments/http", async (original) => ({
  ...(await original<typeof import("../src/server/payments/http")>()),
  checkPublicRequest: vi.fn(),
}));
vi.mock("../src/lib/logger", () => ({ logger: { warn: vi.fn() } }));
import { POST } from "../app/api/pay/submit/route";
import {
  DEFAULT_PRIVACY_SUMMARY,
  parsePayable,
  prepareSubmission,
  privacySummary,
  publicSubmission,
} from "../src/domain/payments";
import { paymentFixtures } from "../src/domain/payments-fixture";

const p = paymentFixtures()[0];
const clientKey = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const details = {
  payableId: p.id,
  payableVersion: p.version,
  identity: { studentId: "TEST-01", name: "Synthetic", program: "BSIT", year: "3", section: "A" },
  extras: {},
  lines: [{ variantId: "L-Polo", quantity: 1 }],
  methodId: "gcash",
  paidCents: 45000,
  transactionReference: "TEST-TRANSACTION",
  consent: true,
};
it("Scenario: drafts retain payer text and omit checkbox flags, honeypot and proof", async () => {
  const { formFields } = await import("../src/components/payments/form-helpers");
  const entries = [
    ["identity-name", "Synthetic"],
    ["extra-note", "Text answer"],
    ["transactionReference", "REF"],
    ["emailReceipt", "on"],
    ["receiptEmailConsent", "on"],
    ["consent", "on"],
    ["website", "trap"],
    ["proof", new File(["synthetic"], "proof.png")],
  ];
  const original = globalThis.FormData;
  vi.stubGlobal(
    "FormData",
    class {
      [Symbol.iterator]() {
        return entries[Symbol.iterator]();
      }
    },
  );
  try {
    expect(formFields({} as HTMLFormElement)).toEqual({
      "identity-name": "Synthetic",
      "extra-note": "Text answer",
      transactionReference: "REF",
    });
  } finally {
    vi.stubGlobal("FormData", original);
  }
});
function request(patch = {}) {
  const form = new FormData();
  form.set("details", JSON.stringify({ ...details, ...patch }));
  form.set(
    "proof",
    new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "proof.png", {
      type: "image/png",
    }),
  );
  return new Request("http://localhost:3002/api/pay/submit", { method: "POST", body: form });
}
beforeEach(() => {
  vi.resetAllMocks();
  store.getPayable.mockResolvedValue(p);
  store.saveProof.mockResolvedValue("synthetic/proof.png");
  store.findRecoverableSubmission.mockResolvedValue(null);
});

describe("lost-response recovery", () => {
  it("returns the original submission for a retry with the same client key", async () => {
    const original = {
      ...prepareSubmission(p, { ...details, clientKey }, []),
      id: "a",
      reference: "PAY-AAAA-BBBB",
      proofPath: "x",
      audit: [],
    };
    store.findRecoverableSubmission.mockResolvedValue(original);
    const response = await POST(request({ clientKey }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.recovered).toBe(true);
    expect(body.submission.reference).toBe("PAY-AAAA-BBBB");
    expect(store.findRecoverableSubmission).toHaveBeenCalledWith(
      p.id,
      clientKey,
      "TEST-01",
      "TEST-TRANSACTION",
    );
    expect(store.saveProof).not.toHaveBeenCalled();
    expect(store.submitPayment).not.toHaveBeenCalled();
  });
  it("submits normally when nothing matches", async () => {
    store.submitPayment.mockImplementation(async () => ({
      ...prepareSubmission(p, { ...details, clientKey }, []),
      id: "b",
      reference: "PAY-CCCC-DDDD",
      proofPath: "synthetic/proof.png",
      audit: [],
    }));
    const response = await POST(request({ clientKey }));
    expect(response.status).toBe(201);
    expect(store.saveProof).toHaveBeenCalledOnce();
  });
  it("skips recovery without a client key", async () => {
    store.submitPayment.mockResolvedValue({
      ...prepareSubmission(p, details, []),
      id: "c",
      reference: "PAY-EEEE-FFFF",
      proofPath: "p",
      audit: [],
    });
    await POST(request());
    expect(store.findRecoverableSubmission).not.toHaveBeenCalled();
  });
  it("keeps only a well-formed client key on the record", () => {
    expect(prepareSubmission(p, { ...details, clientKey }, []).clientKey).toBe(clientKey);
    expect(prepareSubmission(p, { ...details, clientKey: "nope" }, []).clientKey).toBeUndefined();
  });
});

describe("payable promise and privacy summary", () => {
  it("accepts an optional verify-time promise between 1 and 60 days", () => {
    expect(parsePayable({ ...p, verifyWithinDays: 3 }).verifyWithinDays).toBe(3);
    expect(parsePayable({ ...p, verifyWithinDays: "" }).verifyWithinDays).toBeNull();
    expect(parsePayable({ ...p, verifyWithinDays: undefined }).verifyWithinDays).toBeNull();
    expect(() => parsePayable({ ...p, verifyWithinDays: 61 })).toThrow();
  });
  it("falls back to the placeholder summary until the council fills it in", () => {
    expect(privacySummary({ ...p, privacySummary: "" })).toBe(DEFAULT_PRIVACY_SUMMARY);
    expect(privacySummary({ ...p, privacySummary: "Approved text." })).toBe("Approved text.");
  });
  it("exposes the promise on the public projection", () => {
    const s = {
      ...prepareSubmission(p, details, []),
      id: "d",
      reference: "PAY-GGGG-HHHH",
      proofPath: "",
      audit: [],
    };
    expect(publicSubmission(s, { ...p, verifyWithinDays: 2 }).verifyWithinDays).toBe(2);
    expect(publicSubmission(s, p).verifyWithinDays).toBeNull();
  });
});

describe("#104 confirmation must be usable before the draft is cleared", () => {
  it("accepts both PAY reference formats with the shown fields", async () => {
    const { isPublicConfirmation } = await import("../src/components/payments/form-helpers");
    const base = {
      payableTitle: "Org Shirt",
      paymentStatus: "Pending verification",
      totalCents: 45000,
    };
    expect(isPublicConfirmation({ ...base, reference: "PAY-B7FY-WC7Z" })).toBe(true);
    expect(isPublicConfirmation({ ...base, reference: "PAY-ABCDEF-ABCDEF-ABCDEF-ABCDEF" })).toBe(
      true,
    );
  });
  it("rejects null, empty and shape-incomplete bodies", async () => {
    const { isPublicConfirmation } = await import("../src/components/payments/form-helpers");
    expect(isPublicConfirmation(null)).toBe(false);
    expect(isPublicConfirmation(undefined)).toBe(false);
    expect(isPublicConfirmation({})).toBe(false);
    expect(isPublicConfirmation({ reference: "PAY-B7FY-WC7Z" })).toBe(false);
    expect(
      isPublicConfirmation({
        reference: "nope",
        payableTitle: "x",
        paymentStatus: "y",
        totalCents: 1,
      }),
    ).toBe(false);
  });
});

describe("#103 SMTP form refreshes after an intentional revocation", () => {
  it("accepts only well-formed masked settings for the refresh", async () => {
    const { isSettings } = await import("../src/components/admin/settings/email-section");
    expect(isSettings({ version: 2, passwordSaved: false, source: "database", config: {} })).toBe(
      true,
    );
    expect(isSettings({ version: "2", passwordSaved: false, source: "database", config: {} })).toBe(
      false,
    );
    expect(isSettings(null)).toBe(false);
    expect(isSettings({ version: 2, source: "database", config: null })).toBe(false);
  });
});
