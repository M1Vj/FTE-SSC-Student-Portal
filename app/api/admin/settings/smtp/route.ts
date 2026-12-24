import { classifySmtpFailure, smtpFailureReason } from "@/domain/payments-smtp-presets";
import { demand, PaymentError } from "@/domain/payments";
import { readAdminAccounts } from "@/lib/auth/local-auth";
import { claimSmtpTest } from "@/server/payments/upgrade-store";
import { SMTP_ADDRESS_DENIED } from "@/server/payments/smtp-destination";
import { paymentAdmin, paymentFailure, paymentJson, PAYMENT_HEADERS } from "@/server/payments/http";
import {
  emailAddress,
  publicSmtpSettings,
  saveSmtpSettings,
  sendPaymentMail,
  SmtpPasswordRevoked,
  SMTP_PASSWORD_REENTRY,
} from "@/server/payments/email";
export async function GET(request: Request) {
  try {
    await paymentAdmin(request, false, "super");
    return Response.json(await publicSmtpSettings(), { headers: PAYMENT_HEADERS });
  } catch (error) {
    return paymentFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    const actor = await paymentAdmin(request, true, "super");
    const v = await paymentJson(request, 16384);
    if (v.action === "test") {
      const account = readAdminAccounts().find(
        (account) => (account.email || account.username) === actor,
      );
      const recipient = emailAddress(account ? account.email : actor);
      if (!(await claimSmtpTest()))
        throw new PaymentError("Wait a minute before sending another test.", 429);
      try {
        await sendPaymentMail({
          to: recipient,
          subject: "FTE-SSC SMTP test",
          text: "This is a test email from the council's Email (SMTP) settings.",
        });
        return Response.json({ status: "sent", recipient }, { headers: PAYMENT_HEADERS });
      } catch (error) {
        if (!(error instanceof PaymentError) && classifySmtpFailure(error) === "unconfirmed") {
          return Response.json({ status: "unconfirmed" }, { headers: PAYMENT_HEADERS });
        }
        return Response.json(
          {
            status: "failed",
            reason:
              error instanceof PaymentError &&
              [SMTP_PASSWORD_REENTRY, SMTP_ADDRESS_DENIED].includes(error.message)
                ? error.message
                : smtpFailureReason(error),
          },
          { headers: PAYMENT_HEADERS },
        );
      }
    }
    demand(v.action === "save", "Choose save or test.");
    try {
      return Response.json(await saveSmtpSettings(v, actor), { headers: PAYMENT_HEADERS });
    } catch (error) {
      if (!(error instanceof SmtpPasswordRevoked)) throw error;
      // The revocation committed: return the refreshed masked settings with a stable code.
      return Response.json(
        { error: error.message, code: error.code, settings: await publicSmtpSettings() },
        { status: 400, headers: PAYMENT_HEADERS },
      );
    }
  } catch (error) {
    return paymentFailure(error);
  }
}
