import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendMail, closeTransport, createTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const closeTransport = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail, close: closeTransport }));
  return { sendMail, closeTransport, createTransport };
});

const liveState = vi.hoisted(() => ({
  deliveries: new Map<string, Record<string, unknown>>(),
  submission: null as Record<string, unknown> | null,
  payable: null as Record<string, unknown> | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("../src/server/payments/smtp-destination", () => ({
  checkSmtpDestination: () => undefined,
  resolveSmtpDestination: async () => "198.51.100.25",
}));
vi.mock("../src/server/payments/store", () => ({
  paymentBackend: () => ({ mode: "live", url: "https://fake.supabase.invalid", key: "fake-key" }),
  getSubmission: async () => liveState.submission,
  getPayable: async () => liveState.payable,
}));
vi.mock("../src/server/payments/upgrade-store", () => ({
  upgradeSandbox: () => ({ messages: [], failMail: false }),
  readSmtp: async () => null,
  writeSmtp: async () => undefined,
  claimDelivery: async (id: string, retry: boolean) => {
    const existing = liveState.deliveries.get(id);
    if (existing && !retry) return null;
    const claimed = {
      status: "sending",
      reason: "Receipt delivery is in progress or unconfirmed.",
      at: "2026-12-08T00:00:00Z",
      attempt: `attempt-${liveState.deliveries.size + 1}`,
    };
    liveState.deliveries.set(id, claimed);
    return structuredClone(claimed);
  },
  finishDelivery: async (id: string, data: Record<string, unknown>) => {
    const current = liveState.deliveries.get(id);
    if (current?.attempt === data.attempt) liveState.deliveries.set(id, structuredClone(data));
  },
  readDelivery: async (id: string) => structuredClone(liveState.deliveries.get(id) ?? null),
}));

import { classifySmtpFailure } from "../src/domain/payments-smtp-presets";
import { deliverReceipt } from "../src/server/payments/email";
import { paymentFixtures } from "../src/domain/payments-fixture";

describe("RFC 5321 SMTP failure classification and lost-final-reply boundary (#462)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    liveState.deliveries.clear();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://payments.example.test");
    vi.stubEnv("SMTP_HOST", "smtp.example.test");
    vi.stubEnv("SMTP_PORT", "465");
    vi.stubEnv("SMTP_SECURITY", "tls");
    vi.stubEnv("SMTP_USERNAME", "council-mailer");
    vi.stubEnv("SMTP_PASSWORD", "synthetic-secret");
    vi.stubEnv("SMTP_FROM_ADDRESS", "council@example.test");
    const payable = paymentFixtures()[0];
    liveState.payable = payable;
    liveState.submission = {
      id: "sub-462",
      payableId: payable.id,
      payableTitle: payable.title,
      reference: "PAY-4620-TEST",
      version: 2,
      paymentStatus: "verified",
      fulfilmentStatus: "not_released",
      goods: false,
      receiptEmailConsent: true,
      totalCents: 45000,
      lines: [
        {
          variantId: "base",
          label: "Contribution",
          quantity: 1,
          unitCents: 45000,
          totalCents: 45000,
        },
      ],
      method: { kind: "gcash", label: "GCash", transactionReference: "TX-462" },
      identity: {
        studentId: "S-462",
        name: "Synthetic Student",
        email: "student@example.test",
        program: "BSIT",
        year: "3",
      },
      extras: {},
      audit: [
        {
          action: "verified",
          actor: "officer@example.test",
          at: "2026-12-08T00:00:00Z",
          reason: "Matched",
        },
      ],
    };
  });

  it("classifies only concrete pre-acceptance or 4xx/5xx SMTP refusals as definite", () => {
    expect(classifySmtpFailure({ code: "EAUTH", responseCode: 535 })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "EDNS" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "ECONNREFUSED" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "ETLS" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "EENVELOPE" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "ECONNECTION", command: "CONN" })).toBe("definite_refusal");
    expect(classifySmtpFailure({ code: "EMESSAGE", command: "DATA", responseCode: 550 })).toBe(
      "definite_refusal",
    );

    // Generic timeout/disconnect or post-DATA reply loss must remain unconfirmed.
    expect(classifySmtpFailure({ code: "ETIMEDOUT" })).toBe("unconfirmed");
    expect(classifySmtpFailure({ code: "ETIMEDOUT", command: "DATA" })).toBe("unconfirmed");
    expect(classifySmtpFailure({ code: "ECONNRESET", command: "DATA_END" })).toBe("unconfirmed");
    expect(
      classifySmtpFailure({ code: "ESOCKET", message: "Connection closed unexpectedly" }),
    ).toBe("unconfirmed");
    expect(classifySmtpFailure(new Error("socket hang up"))).toBe("unconfirmed");
  });

  it("records status='failed' on a definite pre-acceptance SMTP refusal with zero delivered mail", async () => {
    sendMail.mockRejectedValueOnce(
      Object.assign(new Error("535 5.7.8 Authentication failed"), {
        code: "EAUTH",
        responseCode: 535,
      }),
    );

    await deliverReceipt("sub-462");

    expect(sendMail).toHaveBeenCalledOnce();
    expect(closeTransport).toHaveBeenCalledOnce();
    expect(liveState.deliveries.get("sub-462")).toMatchObject({
      status: "failed",
      reason: "the mail server refused the login",
    });
    expect(liveState.deliveries.get("sub-462")?.unconfirmed).toBeUndefined();
  });

  it("keeps status='sending' with unconfirmed=true when final SMTP reply is lost after acceptance", async () => {
    let acceptedByRemoteServer = 0;
    sendMail.mockImplementationOnce(async () => {
      acceptedByRemoteServer++;
      throw Object.assign(new Error("Connection closed unexpectedly after DATA"), {
        code: "ECONNRESET",
        command: "DATA",
      });
    });

    await deliverReceipt("sub-462");

    expect(acceptedByRemoteServer).toBe(1);
    expect(closeTransport).toHaveBeenCalledOnce();
    const record = liveState.deliveries.get("sub-462");
    expect(record).toMatchObject({
      status: "sending",
      unconfirmed: true,
    });
    expect(String(record?.reason)).toMatch(/may already have been accepted/i);
    // Automatic deduplicated delivery must not resend while unconfirmed.
    await deliverReceipt("sub-462", false);
    expect(sendMail).toHaveBeenCalledOnce();
    expect(acceptedByRemoteServer).toBe(1);
  });
});
