import { describe, expect, it } from "vitest";
import { paymentFixtures } from "../src/domain/payments-fixture";
import {
  canonicalTransactionReference,
  DUPLICATE_TRANSACTION_MESSAGE,
  filterSubmissions,
  prepareSubmission,
  submissionConfirmation,
} from "../src/domain/payments";
import { classCashOrder } from "../src/domain/payments-csv";
import { smtpFailureReason } from "../src/domain/payments-smtp-presets";

const contribution = () => paymentFixtures()[1];
const shirt = () => paymentFixtures()[0];
const cashInput = (
  order: { variantId: string; unitCents: number; paidCents: number },
  quantity = 1,
) => ({
  payableVersion: 1,
  identity: { studentId: "S-1", name: "Synthetic", program: "BSIT", year: "3", section: "A" },
  extras: {},
  lines: [{ variantId: order.variantId, quantity, unitCents: order.unitCents }],
  methodId: "cash",
  transactionReference: "OR-1",
  paidCents: order.paidCents,
  consent: true,
  website: "",
});

describe("PM-01 class-cash contribution value equals the money received", () => {
  it("Scenario: a PHP 200 contribution is saved with totalCents 20000", () => {
    const order = classCashOrder(contribution(), { options: [], quantity: 1, amount: "200" });
    expect(order).toEqual({ variantId: "base", unitCents: 20000, paidCents: 20000 });
    if ("error" in order) throw new Error(order.error);
    const saved = prepareSubmission(contribution(), cashInput(order), [], true);
    expect(saved.totalCents).toBe(20000);
    expect(saved.paidCents).toBe(20000);
  });
  it("Scenario: a multi-item contribution splits the amount into an exact unit", () => {
    const multi = { ...contribution(), maxQuantity: 5 };
    const order = classCashOrder(multi, { options: [], quantity: 2, amount: "300.50" });
    expect(order).toEqual({ variantId: "base", unitCents: 15025, paidCents: 30050 });
    if ("error" in order) throw new Error(order.error);
    expect(prepareSubmission(multi, cashInput(order, 2), [], true).totalCents).toBe(30050);
  });
  it("Scenario: an amount that does not split evenly across items is refused", () => {
    expect(classCashOrder(contribution(), { options: [], quantity: 3, amount: "100" })).toEqual({
      error: "Enter an amount that splits evenly across 3 items.",
    });
  });
  it("Scenario: a contribution below the minimum per item is refused", () => {
    expect(classCashOrder(contribution(), { options: [], quantity: 2, amount: "80" })).toEqual({
      error: "Minimum contribution is ₱50.00 per item.",
    });
  });
  it.each(["", "abc", "1.234", "-5", "1e3", "0.1.2"])(
    "Scenario: malformed amount %j is refused without float parsing",
    (amount) => {
      expect(classCashOrder(contribution(), { options: [], quantity: 1, amount })).toEqual({
        error: "Enter the amount received, for example 150.00.",
      });
    },
  );
  it("Scenario: fixed and variant prices keep the configured unit and take paid cents exactly", () => {
    expect(
      classCashOrder(shirt(), { options: ["M", "Polo"], quantity: 2, amount: "900.10" }),
    ).toEqual({ variantId: "M-Polo", unitCents: 45000, paidCents: 90010 });
    expect(classCashOrder(shirt(), { options: ["X", "Polo"], quantity: 1, amount: "450" })).toEqual(
      {
        error: "Choose an available option.",
      },
    );
  });
});

describe("PM-04 transaction references are canonicalised in the domain", () => {
  const gcash = (transactionReference: string, studentId = "S-1") => ({
    payableVersion: 1,
    identity: { studentId, name: "Synthetic", program: "BSIT", year: "3", section: "A" },
    extras: {},
    lines: [{ variantId: "L-Polo", quantity: 1 }],
    methodId: "gcash",
    transactionReference,
    paidCents: 45000,
    consent: true,
    website: "",
  });
  it("Scenario: case, whitespace and dashes are removed", () => {
    expect(canonicalTransactionReference(" ab-12 \t cd—")).toBe("AB12CD");
    expect(prepareSubmission(shirt(), gcash("1012 345-678901"), []).transactionReference).toBe(
      "1012345678901",
    );
  });
  it.each(["ABC.123", "abc_123", "ABC/123", "ＡＢＣ１２３", "ABC\u200b123", "abc 1-2-3"])(
    "Scenario: %j collides with ABC123",
    (copy) => {
      expect(canonicalTransactionReference(copy)).toBe("ABC123");
      const first = {
        ...prepareSubmission(shirt(), gcash("ABC123"), []),
        id: "x",
        reference: "PAY-AAAA-AAAA",
        proofPath: "",
        audit: [],
      };
      expect(() => prepareSubmission(shirt(), gcash(copy, "S-2"), [first])).toThrow(
        DUPLICATE_TRANSACTION_MESSAGE,
      );
    },
  );
  it.each(["--", " - - ", "._/", "\u200b"])(
    "Scenario: a reference with no letters or digits (%j) is refused",
    (value) => {
      expect(() => prepareSubmission(shirt(), gcash(value), [])).toThrow(
        "Enter the transaction reference.",
      );
    },
  );
  it("Scenario: the sandbox duplicate guard compares canonical forms", () => {
    const first = {
      ...prepareSubmission(shirt(), gcash("1012 345 678901"), []),
      id: "x",
      reference: "PAY-AAAA-AAAA",
      proofPath: "",
      audit: [],
    };
    expect(() => prepareSubmission(shirt(), gcash("1012-345-678901", "S-2"), [first])).toThrow(
      DUPLICATE_TRANSACTION_MESSAGE,
    );
  });
  it("Scenario: officer search finds a canonical reference typed with spaces or dashes", () => {
    const row = {
      ...prepareSubmission(shirt(), gcash("1012 345 678901"), []),
      id: "x",
      reference: "PAY-AAAA-AAAA",
      proofPath: "",
      audit: [],
    };
    for (const query of ["1012 345", "345-6789", "1012345678901"])
      expect(filterSubmissions([row], { query, status: "", fulfilment: "" })).toHaveLength(1);
    expect(filterSubmissions([row], { query: "9999", status: "", fulfilment: "" })).toHaveLength(0);
  });
  it("Scenario: a cancelled claim releases its canonical reference; a refund keeps it locked", () => {
    const first = {
      ...prepareSubmission(shirt(), gcash("ABC123"), []),
      id: "x",
      reference: "PAY-AAAA-AAAA",
      proofPath: "",
      audit: [],
    };
    expect(
      prepareSubmission(shirt(), gcash("ABC.123", "S-2"), [
        { ...first, paymentStatus: "cancelled" },
      ]).transactionReference,
    ).toBe("ABC123");
    expect(() =>
      prepareSubmission(shirt(), gcash("ABC.123", "S-2"), [
        { ...first, paymentStatus: "refunded" },
      ]),
    ).toThrow(DUPLICATE_TRANSACTION_MESSAGE);
  });
});

describe("H-5 receipt email confirmation", () => {
  const withEmail = (required: boolean) => ({
    ...shirt(),
    identityFields: [...shirt().identityFields, { key: "email" as const, required }],
  });
  const input = (email: string, receiptEmailConsent: boolean) => ({
    payableVersion: 1,
    identity: {
      studentId: "S-1",
      name: "Synthetic",
      program: "BSIT",
      year: "3",
      section: "A",
      email,
    },
    extras: {},
    lines: [{ variantId: "L-Polo", quantity: 1 }],
    methodId: "gcash",
    transactionReference: "REF1",
    paidCents: 45000,
    consent: true,
    receiptEmailConsent,
    website: "",
  });
  const record = (email: string, required: boolean, consent: boolean) => ({
    ...prepareSubmission(withEmail(required), input(email, consent), []),
    id: "x",
    reference: "PAY-AAAA-AAAA",
    proofPath: "",
    audit: [],
  });
  it("Scenario: a required address is masked in confirmation without a separate opt-in", () => {
    expect(submissionConfirmation(record("juan@gmail.com", true, false)).receiptEmail).toBe(
      "j•••@gmail.com",
    );
  });
  it("Scenario: an optional or empty address carries no receipt email", () => {
    expect(submissionConfirmation(record("juan@gmail.com", false, true)).receiptEmail).toBeNull();
    expect(submissionConfirmation(record("", false, true)).receiptEmail).toBeNull();
  });
});

describe("M-10 short, safe SMTP failure reasons", () => {
  it.each([
    [{ code: "EAUTH", responseCode: 535 }, "the mail server refused the login"],
    [{ code: "ETIMEDOUT" }, "the connection timed out"],
    [{ code: "ECONNECTION" }, "the mail server could not be reached"],
    [{ code: "ESOCKET", message: "certificate has expired" }, "the secure connection failed"],
    [{ code: "EENVELOPE" }, "the mail server refused the recipient address"],
    [new Error("SMTP recipient refused"), "the mail server refused the recipient address"],
    [new Error("Synthetic transport failure"), "the mail server did not accept the message"],
  ])("Scenario: %j maps to %j", (error, reason) => {
    expect(smtpFailureReason(error)).toBe(reason);
  });
  it("Scenario: a reason never repeats 'could not be sent' or carries server text", () => {
    const reason = smtpFailureReason({ code: "EAUTH", message: "535 5.7.8 user@x bad password" });
    expect(reason).not.toMatch(/could not be sent|user@x|535/);
  });
});
