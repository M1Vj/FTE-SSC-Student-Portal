import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../app/api/admin/settings/smtp/route";
import { PaymentError } from "@/domain/payments";
import { sendPaymentMail, SMTP_PASSWORD_REENTRY } from "@/server/payments/email";
import { SMTP_ADDRESS_DENIED } from "@/server/payments/smtp-destination";
import { claimSmtpTest } from "@/server/payments/upgrade-store";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/local-auth", () => ({ readAdminAccounts: () => [] }));
vi.mock("@/server/payments/store", () => ({}));
vi.mock("@/server/payments/upgrade-store", () => ({ claimSmtpTest: vi.fn() }));
vi.mock("@/server/payments/http", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/payments/http")>()),
  paymentAdmin: async () => "admin@example.invalid",
}));
vi.mock("@/server/payments/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/payments/email")>()),
  sendPaymentMail: vi.fn(),
}));

function sendTest() {
  return POST(
    new Request("https://example.invalid/api/admin/settings/smtp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test", version: 2, to: "other@example.invalid" }),
    }),
  );
}

describe("SMTP test delivery", () => {
  beforeEach(() => {
    vi.mocked(claimSmtpTest).mockReset().mockResolvedValue(true);
    vi.mocked(sendPaymentMail).mockReset().mockResolvedValue(undefined);
  });

  it("reports an acknowledged send to the signed-in admin", async () => {
    const response = await sendTest();
    expect(await response.json()).toEqual({ status: "sent", recipient: "admin@example.invalid" });
    expect(sendPaymentMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "admin@example.invalid" }),
      2,
    );
  });

  it.each([
    { code: "ESOCKET", command: "DATA_END" },
    { code: "ETIMEDOUT", command: "DATA" },
    { code: "ECONNECTION" },
  ])("leaves $code without a definitive reply unconfirmed and respects cooldown", async (error) => {
    vi.mocked(sendPaymentMail).mockRejectedValueOnce({
      ...error,
      message: "private transport detail",
    });
    vi.mocked(claimSmtpTest).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const response = await sendTest();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ status: "unconfirmed" });
    expect((await sendTest()).status).toBe(429);
    expect(sendPaymentMail).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      { command: "DATA", responseCode: 550, message: "private transport detail" },
      "the mail server did not accept the message",
    ],
    [{ code: "ESOCKET", originalCode: "ECONNREFUSED" }, "the mail server could not be reached"],
    [{ code: "EAUTH" }, "the mail server refused the login"],
    [new PaymentError(SMTP_PASSWORD_REENTRY), SMTP_PASSWORD_REENTRY],
    [new PaymentError(SMTP_ADDRESS_DENIED), SMTP_ADDRESS_DENIED],
    [
      new PaymentError("Configure SMTP settings before sending email."),
      "email (SMTP) isn't set up",
    ],
  ])("keeps a definite failure actionable (case %#)", async (error, reason) => {
    vi.mocked(sendPaymentMail).mockRejectedValueOnce(error);
    const response = await sendTest();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "failed", reason });
  });
});
