import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/env", () => ({
  getSupabaseEnv: () => null,
  hasAnySupabaseConfiguration: () => false,
}));
vi.mock("../src/lib/supabase/service-role", () => ({ readServiceRoleKey: () => null }));
import { findRecoverableSubmission, submitPayment } from "../src/server/payments/store";
import { DUPLICATE_TRANSACTION_MESSAGE } from "../src/domain/payments";
import { paymentFixtures } from "../src/domain/payments-fixture";

const shirt = paymentFixtures()[0];
const clientKey = "11111111-1111-4111-8111-111111111111";
const details = (studentId: string, transactionReference: string) => ({
  payableVersion: shirt.version,
  identity: { studentId, name: "Synthetic", program: "BSIT", year: "3", section: "A" },
  extras: {},
  lines: [{ variantId: "L-Polo", quantity: 1 }],
  methodId: "gcash",
  transactionReference,
  paidCents: 45000,
  consent: true,
  clientKey,
});
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  delete (globalThis as Record<string, unknown>).__ftePaymentsSandbox;
  delete (globalThis as Record<string, unknown>).__ftePaymentsUpgrade;
});

describe("PM-04 transaction references are canonical in the store", () => {
  it("Scenario: a spaced GCash reference and its dashed copy are one claim", async () => {
    const first = await submitPayment(shirt.id, details("S-1", "1012 345 678901"), "a/b.png");
    expect(first.transactionReference).toBe("1012345678901");
    for (const copy of ["1012345678901", "1012-345-678901", " 1012  345-678901 "])
      await expect(submitPayment(shirt.id, details("S-2", copy), "a/c.png")).rejects.toThrow(
        DUPLICATE_TRANSACTION_MESSAGE,
      );
  });
  it("Scenario: lost-response recovery matches the canonical reference", async () => {
    const first = await submitPayment(shirt.id, details("S-1", "ab-12 cd"), "a/b.png");
    const found = await findRecoverableSubmission(shirt.id, clientKey, "s-1", "AB12-CD");
    expect(found?.id).toBe(first.id);
  });
  it.each(["ABC.123", "abc_123", "ＡＢＣ１２３", "ABC\u200b123"])(
    "Scenario: recovery recognises the allowlisted spelling %j",
    async (reference) => {
      const first = await submitPayment(shirt.id, details("S-1", "ABC123"), "a/b.png");
      expect((await findRecoverableSubmission(shirt.id, clientKey, "S-1", reference))?.id).toBe(
        first.id,
      );
    },
  );
});

describe("M-6 receipt email filter for volume", () => {
  it("Scenario: officers filter by receipt email state and rows carry it", async () => {
    const { submissionPage, updateSubmission, savePayable, getPayable } = await import(
      "../src/server/payments/store"
    );
    const { upgradeSandbox } = await import("../src/server/payments/upgrade-store");
    const p = (await getPayable(shirt.id))!;
    await savePayable(
      { ...p, identityFields: [...p.identityFields, { key: "email", required: true }] },
      "officer",
    );
    const make = async (id: string, email: string) => {
      const d = details(id, `REF${id}`);
      const s = await submitPayment(
        shirt.id,
        {
          ...d,
          payableVersion: (await getPayable(shirt.id))!.version,
          identity: { ...d.identity, email },
          clientKey: undefined,
        },
        "a/b.png",
      );
      return updateSubmission(
        s.id,
        { version: 1, action: "verified", historyChecked: true },
        "officer",
      );
    };
    const failed = await make("F1", "f@example.invalid");
    const sent = await make("S1", "s@example.invalid");
    const saved = (await getPayable(shirt.id))!;
    await savePayable(
      { ...saved, identityFields: saved.identityFields.filter((field) => field.key !== "email") },
      "officer",
    );
    const none = await make("N1", "");
    const at = new Date().toISOString();
    upgradeSandbox().deliveries.set(failed.id, { status: "failed", reason: "x", at, attempt: "a" });
    upgradeSandbox().deliveries.set(sent.id, { status: "sent", reason: "", at, attempt: "b" });
    const page = (email: string) =>
      submissionPage(shirt.id, { query: "", status: "", fulfilment: "", email, page: 1 });
    expect((await page("failed")).submissions.map((s) => s.id)).toEqual([failed.id]);
    expect((await page("sent")).submissions.map((s) => s.id)).toEqual([sent.id]);
    expect((await page("not_requested")).submissions.map((s) => s.id)).toEqual([none.id]);
    const all = await page("");
    expect(all.total).toBe(3);
    expect(Object.fromEntries(all.submissions.map((s) => [s.id, s.receiptDelivery]))).toEqual({
      [failed.id]: "failed",
      [sent.id]: "sent",
      [none.id]: "not_requested",
    });
  });
  it("Scenario: the email filter accepts only known values", async () => {
    const { parseSubmissionFilters } = await import("../src/domain/payments");
    expect(parseSubmissionFilters(new URLSearchParams("email=failed")).email).toBe("failed");
    expect(parseSubmissionFilters(new URLSearchParams("")).email).toBe("");
    expect(() => parseSubmissionFilters(new URLSearchParams("email=bogus"))).toThrow(
      "Invalid receipt email filter.",
    );
  });
});
