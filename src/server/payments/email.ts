import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { demand, money, PaymentError } from "@/domain/payments";
import { paymentReceipt } from "@/domain/payments-up1";
import { getPayable, getSubmission, paymentBackend } from "./store";
import {
  claimDelivery,
  finishDelivery,
  readSmtp,
  writeSmtp,
  upgradeSandbox,
  type EmailDelivery,
  type ExpectedDeliverySnapshot,
  type StoredSmtp,
} from "./upgrade-store";

import {
  SMTP_PRESETS,
  classifySmtpFailure,
  smtpFailureReason,
} from "@/domain/payments-smtp-presets";
import { checkSmtpDestination, resolveSmtpDestination } from "./smtp-destination";
export const SMTP_PASSWORD_REENTRY =
  "Re-enter the password because the server or username changed.";
export class SmtpSettingsChanged extends PaymentError {
  constructor(readonly settings: ReturnType<typeof maskedSmtpSettings>) {
    super("SMTP settings changed. Review the saved settings before trying again.", 409);
  }
}
function checkVersion(saved: StoredSmtp | null, expected: unknown) {
  if (expected !== (saved?.version ?? 0)) throw new SmtpSettingsChanged(maskedSmtpSettings(saved));
}
function encryptionKey(): Buffer {
  const key = process.env.SETTINGS_ENCRYPTION_KEY ?? "";
  if (!/^[a-fA-F0-9]{64}$/.test(key))
    throw new PaymentError(
      "SMTP encryption is unavailable. Ask the site administrator to enable secure storage.",
      503,
    );
  return Buffer.from(key, "hex");
}
export function encryptSmtpPassword(password: string): string {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from("fte-payment-smtp:v1"));
  const encrypted = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    encrypted.toString("base64"),
  ].join(".");
}
export function decryptSmtpPassword(ciphertext: string): string {
  try {
    const [version, iv, tag, data, extra] = ciphertext.split(".");
    demand(version === "v1" && !extra && !!data, "Invalid ciphertext.");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64"));
    decipher.setAAD(Buffer.from("fte-payment-smtp:v1"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString(
      "utf8",
    );
  } catch {
    throw new PaymentError(
      "The saved SMTP password could not be decrypted. Check the encryption key or replace the password.",
      503,
    );
  }
}
function field(value: unknown, max = 254): string {
  demand(
    typeof value === "string" && value.length <= max && !/[\p{Cc}]/u.test(value),
    "Check SMTP settings fields.",
  );
  return value.trim();
}
export function emailAddress(value: unknown): string {
  const s = field(value);
  demand(/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(s), "Enter a single valid email address.");
  return s;
}
function parseConfig(v: Record<string, unknown>): StoredSmtp["config"] {
  const host = field(v.host);
  checkSmtpDestination(host, Number(v.port));
  demand(
    /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host) &&
      host.includes(".") &&
      !host.endsWith(".local") &&
      host !== "localhost",
    "Enter an SMTP hostname.",
  );
  demand(
    Number.isSafeInteger(v.port) && (v.port as number) >= 1 && (v.port as number) <= 65535,
    "Enter a valid SMTP port.",
  );
  demand(v.security === "tls" || v.security === "starttls", "Choose SSL/TLS or STARTTLS.");
  const username = field(v.username);
  demand(username, "Enter the SMTP username.");
  return {
    host,
    port: v.port as number,
    security: v.security,
    username,
    fromName: field(v.fromName, 160),
    fromAddress: emailAddress(v.fromAddress),
    replyTo: v.replyTo ? emailAddress(v.replyTo) : "",
  };
}
export async function publicSmtpSettings() {
  return maskedSmtpSettings(await readSmtp());
}
function maskedSmtpSettings(saved: StoredSmtp | null) {
  const config = saved?.config;
  return {
    source: saved ? "database" : process.env.SMTP_HOST ? "environment" : "empty",
    version: saved?.version ?? 0,
    config: config
      ? {
          host: config.host,
          port: config.port,
          security: config.security,
          username: config.username,
          fromName: config.fromName,
          fromAddress: config.fromAddress,
          replyTo: config.replyTo,
        }
      : null,
    passwordSaved: !!saved?.passwordCiphertext || (!saved && !!process.env.SMTP_PASSWORD),
    encryptionAvailable:
      paymentBackend().mode === "sandbox" ||
      /^[a-fA-F0-9]{64}$/.test(process.env.SETTINGS_ENCRYPTION_KEY ?? ""),
    presets: SMTP_PRESETS,
  };
}
/** Whether receipts can be sent at all, without decrypting or contacting the server. */
export async function smtpSetup(): Promise<"ready" | "off" | "key_missing"> {
  const saved = await readSmtp();
  const keyOk = /^[a-fA-F0-9]{64}$/.test(process.env.SETTINGS_ENCRYPTION_KEY ?? "");
  if (saved) {
    if (!saved.passwordCiphertext) return "off";
    return paymentBackend().mode === "sandbox" || keyOk ? "ready" : "key_missing";
  }
  if (paymentBackend().mode === "sandbox") return "ready";
  return process.env.SMTP_HOST && process.env.SMTP_PASSWORD ? "ready" : "off";
}
export async function saveSmtpSettings(input: Record<string, unknown>, actor: string) {
  const config = parseConfig(input),
    old = await readSmtp();
  checkVersion(old, input.version);
  const destinationChanged =
    old &&
    (["host", "port", "security", "username"] as const).some(
      (key) => old.config[key] !== config[key],
    );
  // An incomplete edit must neither move the old secret nor disable the working server.
  let ciphertext = destinationChanged ? undefined : old?.passwordCiphertext;
  if (input.password !== undefined && input.password !== "") {
    demand(
      typeof input.password === "string" &&
        input.password.trim().length >= 1 &&
        input.password.length <= 4096 &&
        !/[\r\n\0]/.test(input.password),
      "Enter a valid replacement SMTP password.",
    );
    ciphertext = encryptSmtpPassword(input.password);
  }
  demand(ciphertext, old ? SMTP_PASSWORD_REENTRY : "Enter an SMTP password.");
  const next = { version: (old?.version ?? 0) + 1, config, passwordCiphertext: ciphertext };
  try {
    await writeSmtp(next, actor);
  } catch (error) {
    // A competing save can also win between the read and the guarded database write.
    if (
      error instanceof PaymentError &&
      (error.status === 409 || error.message === "SMTP settings changed. Refresh.")
    )
      checkVersion(await readSmtp(), input.version);
    throw error;
  }
  return maskedSmtpSettings(next);
}
function smtpCredentials(saved: StoredSmtp | null) {
  if (saved) {
    demand(saved.passwordCiphertext, SMTP_PASSWORD_REENTRY);
    return { ...saved.config, password: decryptSmtpPassword(saved.passwordCiphertext) };
  }
  demand(process.env.SMTP_HOST, "Configure SMTP settings before sending email.");
  const config = parseConfig({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? "465"),
    security: process.env.SMTP_SECURITY ?? "tls",
    username: process.env.SMTP_USERNAME,
    fromName: process.env.SMTP_FROM_NAME ?? "FTE-SSC",
    fromAddress: process.env.SMTP_FROM_ADDRESS,
    replyTo: process.env.SMTP_REPLY_TO ?? "",
  });
  demand(process.env.SMTP_PASSWORD, "Configure the SMTP password.");
  return { ...config, password: process.env.SMTP_PASSWORD };
}
export async function sendPaymentMail(
  message: { to: string; subject: string; text: string },
  expectedVersion?: number,
) {
  // Validate the actual send snapshot before decryption, DNS or transport creation.
  const saved = await readSmtp();
  if (expectedVersion !== undefined) checkVersion(saved, expectedVersion);
  if (paymentBackend().mode === "sandbox") {
    if (saved) demand(saved.passwordCiphertext, SMTP_PASSWORD_REENTRY);
    if (upgradeSandbox().failMail) {
      throw Object.assign(new Error("Synthetic transport failure"), { code: "ECONNREFUSED" });
    }
    upgradeSandbox().messages.push(structuredClone(message));
    return;
  }
  const config = smtpCredentials(saved);
  const address = await resolveSmtpDestination(config.host, config.port);
  const transport = nodemailer.createTransport({
    host: address,
    port: config.port,
    secure: config.security === "tls",
    requireTLS: config.security === "starttls",
    auth: { user: config.username, pass: config.password },
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true, servername: config.host },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
    dnsTimeout: 10000,
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    const result = await transport.sendMail({
      from: { name: config.fromName, address: config.fromAddress },
      replyTo: config.replyTo || undefined,
      ...message,
    });
    if (!result.accepted?.length) {
      throw Object.assign(new Error("SMTP recipient refused"), { code: "EENVELOPE" });
    }
  } finally {
    transport.close();
  }
}
export function receiptOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PaymentError("Configure the council website URL for receipts.", 503);
  }
  demand(
    !url.username &&
      !url.password &&
      (url.protocol === "https:" ||
        (paymentBackend().mode === "sandbox" && url.origin === "http://localhost:3002")),
    "Configure an HTTPS council website URL.",
  );
  return url.origin;
}
export type CheckedDeliveryResult =
  | { claimed: true; delivery: EmailDelivery }
  | { claimed: false; reason: "stale" | "cooldown"; delivery: EmailDelivery | null };
export type UncheckedDeliveryResult = {
  claimed: boolean;
  delivery: EmailDelivery | null;
};

export async function deliverReceipt(id: string, retry?: boolean): Promise<UncheckedDeliveryResult>;
export async function deliverReceipt(
  id: string,
  retry: boolean,
  expected: ExpectedDeliverySnapshot,
): Promise<CheckedDeliveryResult>;
export async function deliverReceipt(
  id: string,
  retry = false,
  expected?: ExpectedDeliverySnapshot,
): Promise<UncheckedDeliveryResult | CheckedDeliveryResult> {
  const s = await getSubmission(id);
  demand(s, "Submission not found.");
  demand(
    s.paymentStatus === "verified" && s.receiptEmailConsent && s.identity.email,
    "A verified payment with an address eligible for receipt delivery is required.",
  );
  let claimed: EmailDelivery;
  if (expected !== undefined) {
    const claim = await claimDelivery(id, retry, expected);
    if (!claim.claimed) {
      return { claimed: false, reason: claim.reason, delivery: claim.delivery };
    }
    claimed = claim.delivery;
  } else {
    const claim = await claimDelivery(id, retry);
    if (!claim) return { claimed: false, delivery: null };
    claimed = claim;
  }
  try {
    const p = await getPayable(s.payableId),
      receipt = paymentReceipt(s, p);
    demand(receipt.validity === "VALID", "Verification evidence is unavailable.");
    await sendPaymentMail({
      to: emailAddress(s.identity.email),
      subject: `Council payment acknowledgement ${s.reference}`,
      text: [
        s.reference,
        `Collection: ${s.payableTitle}`,
        `${receipt.amountLabel}: ${money(receipt.totalCents)}`,
        ...(receipt.fullTotalCents == null
          ? []
          : [`Full order value: ${money(receipt.fullTotalCents)}`]),
        `Status: ${receipt.paymentStatus}`,
        `${receiptOrigin()}/pay/receipt/${encodeURIComponent(s.reference)}`,
        "Enter your student ID on that page to check the current record.",
        receipt.amountNotice,
        "This does not confirm release of goods.",
      ].join("\n"),
    });
  } catch (error) {
    // Never persist SMTP/provider exception text: it can contain credentials or addresses.
    const definite =
      error instanceof PaymentError || classifySmtpFailure(error) === "definite_refusal";
    const finalDelivery: EmailDelivery = definite
      ? {
          ...claimed,
          status: "failed",
          reason: smtpFailureReason(error),
          at: new Date().toISOString(),
        }
      : {
          ...claimed,
          status: "sending",
          unconfirmed: true,
          reason:
            "The mail server response was lost after sending. The receipt may already have been accepted; check before sending another copy.",
          at: new Date().toISOString(),
        };
    await finishDelivery(id, finalDelivery);
    return { claimed: true, delivery: finalDelivery };
  }
  // An acknowledged send cannot be undone by a delivery-record failure.
  // Keep the claimed attempt unconfirmed (or its applied sent result) intact.
  const sentDelivery: EmailDelivery = {
    ...claimed,
    status: "sent",
    reason: "",
    at: new Date().toISOString(),
  };
  try {
    await finishDelivery(id, sentDelivery);
  } catch {
    throw new PaymentError(
      "Receipt send was accepted, but the delivery record could not be confirmed. The previous send may already have been accepted; resending can send another copy.",
      503,
    );
  }
  return { claimed: true, delivery: sentDelivery };
}
