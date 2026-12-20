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

export type SmtpFailureDisposition = "definite_refusal" | "unconfirmed";

const ALWAYS_PRE_CONNECT_OS_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);
const CONNECT_PHASE_REACHABILITY_CODES = new Set(["EHOSTUNREACH", "ENETUNREACH"]);
const REACHABILITY_OS_CODES = new Set([
  ...ALWAYS_PRE_CONNECT_OS_CODES,
  ...CONNECT_PHASE_REACHABILITY_CODES,
]);
const DEFINITE_PRE_ACCEPTANCE_CODES = new Set([
  "EAUTH",
  "EDNS",
  ...ALWAYS_PRE_CONNECT_OS_CODES,
  "ETLS",
  "EENVELOPE",
]);
const POST_DATA_COMMANDS = new Set(["DATA", "DATA_END"]);

/**
 * Classifies an SMTP send failure per RFC 5321 §4.5.3.2.6.
 * Only errors with concrete pre-acceptance or explicit SMTP 4xx/5xx refusal
 * evidence are definite refusals. Generic timeouts, disconnects, ECONNECTION
 * without a pre-connect OS socket error, reachability errors outside connect(),
 * or post-DATA reply loss remain unconfirmed because the server may have accepted the mail.
 */
export function classifySmtpFailure(error: unknown): SmtpFailureDisposition {
  if (!error || typeof error !== "object") return "unconfirmed";
  const e = error as {
    name?: unknown;
    code?: unknown;
    originalCode?: unknown;
    syscall?: unknown;
    command?: unknown;
    responseCode?: unknown;
    message?: unknown;
    preAcceptance?: unknown;
  };
  if (e.preAcceptance === true || e.name === "PaymentError") return "definite_refusal";
  const code = typeof e.code === "string" ? e.code : "";
  const originalCode = typeof e.originalCode === "string" ? e.originalCode : "";
  const syscall = typeof e.syscall === "string" ? e.syscall : "";
  const command = typeof e.command === "string" ? e.command.toUpperCase() : "";
  const responseCode =
    typeof e.responseCode === "number" && Number.isInteger(e.responseCode) ? e.responseCode : null;
  if (responseCode !== null && responseCode >= 400 && responseCode < 600) {
    return "definite_refusal";
  }
  // Nodemailer's _actionDATA emits EENVELOPE with command="DATA" before transmitting
  // the message body when DATA receives a malformed non-2xx/non-3xx reply.
  if (code === "EENVELOPE") return "definite_refusal";
  if (POST_DATA_COMMANDS.has(command)) return "unconfirmed";
  if (DEFINITE_PRE_ACCEPTANCE_CODES.has(code)) return "definite_refusal";
  if (CONNECT_PHASE_REACHABILITY_CODES.has(code) && syscall === "connect") {
    return "definite_refusal";
  }
  if (code === "ECONNECTION" || code === "ESOCKET") {
    if (ALWAYS_PRE_CONNECT_OS_CODES.has(originalCode)) return "definite_refusal";
    if (CONNECT_PHASE_REACHABILITY_CODES.has(originalCode) && syscall === "connect") {
      return "definite_refusal";
    }
  }
  const message = typeof e.message === "string" ? e.message : "";
  if (
    /Configure (the )?SMTP|Re-enter the password|encryption is unavailable|decrypted/i.test(message)
  ) {
    return "definite_refusal";
  }
  return "unconfirmed";
}

/**
 * A short lower-case reason for officers, read after "Not sent:" or "Test failed:".
 * Built only from transport error codes; server text is never shown.
 */
export function smtpFailureReason(error: unknown): string {
  const e = (error ?? {}) as {
    code?: unknown;
    originalCode?: unknown;
    responseCode?: unknown;
    message?: unknown;
  };
  const code = typeof e.code === "string" ? e.code : "";
  const originalCode = typeof e.originalCode === "string" ? e.originalCode : "";
  const message = typeof e.message === "string" ? e.message : "";
  if (
    /Configure (the )?SMTP|Re-enter the password|encryption is unavailable|decrypted/i.test(message)
  )
    return "email (SMTP) isn't set up";
  if (code === "EAUTH" || e.responseCode === 535) return "the mail server refused the login";
  if (code === "ETIMEDOUT" || /timed? ?out/i.test(message)) return "the connection timed out";
  if (/certificate|tls|ssl/i.test(message) || code === "ETLS")
    return "the secure connection failed";
  if (
    code === "ECONNECTION" ||
    code === "EDNS" ||
    REACHABILITY_OS_CODES.has(code) ||
    REACHABILITY_OS_CODES.has(originalCode)
  )
    return "the mail server could not be reached";
  if (code === "EENVELOPE" || /recipient refused/i.test(message))
    return "the mail server refused the recipient address";
  return "the mail server did not accept the message";
}
