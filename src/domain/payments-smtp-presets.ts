export const SMTP_PRESETS = [
  {
    name: "Gmail / Google Workspace",
    host: "smtp.gmail.com",
    port: 465,
    security: "tls",
    help: "Use an app password. Gmail and Workspace enforce daily sending limits; check your account's current limits.",
  },
  {
    name: "Brevo",
    host: "smtp-relay.brevo.com",
    port: 587,
    security: "starttls",
    help: "Use your Brevo SMTP login and SMTP key, not the API key.",
  },
  {
    name: "Amazon SES",
    host: "email-smtp.<region>.amazonaws.com",
    port: 587,
    security: "starttls",
    help: "Choose your SES region and use its SMTP credentials. Sandbox accounts can send only to verified recipients.",
  },
  {
    name: "Resend SMTP",
    host: "smtp.resend.com",
    port: 465,
    security: "tls",
    help: "Use username resend, an API key as the SMTP password, and a verified sender domain.",
  },
] as const;

/**
 * A short lower-case reason for officers, read after "Not sent:" or "Test failed:".
 * Built only from transport error codes; server text is never shown.
 */
export function smtpFailureReason(error: unknown): string {
  const e = (error ?? {}) as { code?: unknown; responseCode?: unknown; message?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const message = typeof e.message === "string" ? e.message : "";
  if (
    /Configure (the )?SMTP|Re-enter the password|encryption is unavailable|decrypted/i.test(message)
  )
    return "email (SMTP) isn't set up";
  if (code === "EAUTH" || e.responseCode === 535) return "the mail server refused the login";
  if (code === "ETIMEDOUT" || /timed? ?out/i.test(message)) return "the connection timed out";
  if (/certificate|tls|ssl/i.test(message) || code === "ETLS")
    return "the secure connection failed";
  if (code === "ECONNECTION" || code === "EDNS" || code === "ECONNREFUSED")
    return "the mail server could not be reached";
  if (code === "EENVELOPE" || /recipient refused/i.test(message))
    return "the mail server refused the recipient address";
  return "the mail server did not accept the message";
}
