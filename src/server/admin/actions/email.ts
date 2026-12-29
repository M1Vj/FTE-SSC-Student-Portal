"use server";

import "server-only";

import { getAdminAccess } from "@/server/admin/permissions";
import { getAdminStore, getWriteCapability } from "@/server/admin/get-store";
import { guardMutation } from "@/server/admin/guard";
import { fail, type AdminResult } from "@/server/admin/result";
import type { EmailSettingsValue, EmailTestStatus } from "@/server/admin/store";
import { getMessageContact } from "@/server/admin/message-contacts";
import {
  getEmailSettings,
  readReplyAttempt,
  removeEmailKey,
  saveEmailSettings,
  sendEmail,
  sendTestEmail,
} from "@/server/admin/email";
import {
  parseEmailProviderKey,
  parseEmailSettingsPatch,
  parseFormData,
  parseId,
  parseReplyToMessageInput,
} from "@/server/admin/validation";

export type EmailSettingsResult = {
  settings: EmailSettingsValue;
  keyConfigured: boolean;
  keyLast4: string;
};

async function requireSuperAdminEmail(): Promise<AdminResult<never> | null> {
  const access = await getAdminAccess();
  if (!access.isSuperAdmin) {
    return fail("forbidden", "Only a council admin can change email settings.");
  }
  return null;
}

/**
 * Saves the council email settings (lane DAL3b). Super admin only. The
 * provider key is write-only: an empty key keeps the stored one.
 */
export async function saveEmailSettingsAction(
  _previous: AdminResult<EmailSettingsResult> | null,
  formData: FormData,
): Promise<AdminResult<EmailSettingsResult>> {
  const denied = await requireSuperAdminEmail();
  if (denied) return denied;
  const fields = parseFormData(formData, [
    "emailFrom",
    "emailNotifyTo",
    "notifyOnFeedback",
    "allowEmailReplies",
    "askEmailOnFeedback",
    "providerKey",
  ]);
  if (!fields.ok) return fail("invalid_input", "Email settings are invalid.", fields.fieldErrors);
  const patch = parseEmailSettingsPatch({
    ...(fields.value.emailFrom !== undefined ? { emailFrom: fields.value.emailFrom } : {}),
    ...(fields.value.emailNotifyTo !== undefined
      ? { emailNotifyTo: fields.value.emailNotifyTo.split(",").map((entry) => entry.trim()) }
      : {}),
    ...(fields.value.notifyOnFeedback !== undefined
      ? { notifyOnFeedback: fields.value.notifyOnFeedback === "true" }
      : {}),
    ...(fields.value.allowEmailReplies !== undefined
      ? { allowEmailReplies: fields.value.allowEmailReplies === "true" }
      : {}),
    ...(fields.value.askEmailOnFeedback !== undefined
      ? { askEmailOnFeedback: fields.value.askEmailOnFeedback === "true" }
      : {}),
  });
  if (!patch.ok) return fail("invalid_input", "Email settings are invalid.", patch.fieldErrors);
  const key = parseEmailProviderKey(fields.value.providerKey ?? "");
  if (!key.ok) return fail("invalid_input", "Email settings are invalid.", key.fieldErrors);
  const guarded = await guardMutation("admin-access");
  if (!guarded.ok) return guarded;
  const saved = await saveEmailSettings(patch.value, key.value, guarded.data);
  if (!saved.ok) return saved;
  const refreshed = await getEmailSettings();
  return {
    ok: true,
    mode: getWriteCapability().mode,
    data: {
      settings: {
        emailFrom: refreshed.emailFrom,
        emailNotifyTo: refreshed.emailNotifyTo,
        notifyOnFeedback: refreshed.notifyOnFeedback,
        allowEmailReplies: refreshed.allowEmailReplies,
        askEmailOnFeedback: refreshed.askEmailOnFeedback,
      },
      keyConfigured: refreshed.keyConfigured,
      keyLast4: refreshed.keyLast4,
    },
  };
}

/**
 * Sends a test email through the SAVED settings to an explicit recipient
 * (DAL3c #17). Super admin only. Sandbox never sends; the message lands in
 * the preview outbox. The UI defaults the recipient to the super admin's
 * own email.
 */
export async function sendTestEmailAction(
  _previous: AdminResult<EmailTestStatus> | null,
  formData: FormData,
): Promise<AdminResult<EmailTestStatus>> {
  const denied = await requireSuperAdminEmail();
  if (denied) return denied;
  const fields = parseFormData(formData, ["recipient"]);
  if (!fields.ok) return fail("invalid_input", "Recipient is invalid.", fields.fieldErrors);
  const guarded = await guardMutation("admin-access");
  if (!guarded.ok) return guarded;
  return sendTestEmail(fields.value.recipient ?? "", guarded.data);
}

/**
 * Removes the saved provider key (DAL3c #17). Super admin only. Requires
 * an explicit confirmation flag so a stray submit cannot drop the key.
 */
export async function removeEmailKeyAction(
  _previous: AdminResult<{ configured: boolean }> | null,
  formData: FormData,
): Promise<AdminResult<{ configured: boolean }>> {
  const denied = await requireSuperAdminEmail();
  if (denied) return denied;
  const fields = parseFormData(formData, ["confirm"]);
  if (!fields.ok) return fail("invalid_input", "Confirmation is invalid.", fields.fieldErrors);
  const guarded = await guardMutation("admin-access");
  if (!guarded.ok) return guarded;
  return removeEmailKey(guarded.data, fields.value.confirm === "true");
}

type ReplyOutcome = { testMode: boolean; historyRecorded: boolean };

const attemptPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export async function checkMessageReplyAction(
  messageId: string,
  attempt: string,
): Promise<AdminResult<{ confirmed: boolean; testMode: boolean }>> {
  const access = await getAdminAccess();
  if (!access.isSuperAdmin || !access.sections.includes("messages")) {
    return fail("forbidden", "You cannot check email replies.");
  }
  const id = parseId(messageId);
  if (!id.ok || typeof attempt !== "string" || !attemptPattern.test(attempt)) {
    return fail("invalid_input", "Reply attempt is invalid.");
  }
  const data = await readReplyAttempt(id.value, attempt);
  if (!data) return fail("upstream_error", "Reply History is unavailable.");
  return { ok: true, mode: data.testMode ? "sandbox" : "live", data };
}

function replyUnavailable() {
  return {
    ...fail(
      "upstream_error",
      "Reply settings or contact details are unavailable. Try again later.",
    ),
    notAttempted: true as const,
  };
}

/**
 * Replies to a feedback message by email (lane DAL3b). Super admin only,
 * requires allow_email_replies and a sender email on the message.
 */
export async function replyToMessageAction(
  _previous: AdminResult<ReplyOutcome> | null,
  formData: FormData,
): Promise<AdminResult<ReplyOutcome> & { notAttempted?: true }> {
  const denied = await requireSuperAdminEmail();
  if (denied) return denied;
  const fields = parseFormData(formData, ["id", "subject", "body", "attempt", "retry"]);
  if (!fields.ok) return fail("invalid_input", "Reply input is invalid.", fields.fieldErrors);
  const attempt = fields.value.attempt;
  if (fields.value.retry !== undefined && (!attempt || fields.value.retry !== "true")) {
    return fail("invalid_input", "Reply retry is invalid.");
  }
  if (attempt !== undefined && !attemptPattern.test(attempt)) {
    return fail("invalid_input", "Reply attempt is invalid.");
  }
  const id = parseId(fields.value.id ?? "");
  if (!id.ok) return fail("invalid_input", "Message ID is invalid.", id.fieldErrors);
  const reply = parseReplyToMessageInput({
    subject: fields.value.subject,
    body: fields.value.body,
  });
  if (!reply.ok) return fail("invalid_input", "Reply input is invalid.", reply.fieldErrors);
  const settings = await getEmailSettings({ requireReplyFlag: true }).catch(() => null);
  if (!settings) return replyUnavailable();
  if (!settings.allowEmailReplies) {
    return fail("forbidden", "Email replies are turned off in Settings.");
  }
  const senderEmail = await getMessageContact(id.value, { reportUnavailable: true }).catch(
    () => undefined,
  );
  if (senderEmail === undefined) return replyUnavailable();
  if (!senderEmail) {
    return fail("invalid_input", "This message has no sender email to reply to.");
  }
  const guarded = await guardMutation("admin-messages");
  if (!guarded.ok) return { ...guarded, notAttempted: true };
  // An audit row can land between the read-only check and a warned retry.
  if (attempt && fields.value.retry) {
    const previous = await checkMessageReplyAction(id.value, attempt);
    if (!previous.ok) return previous;
    if (previous.data.confirmed) {
      return {
        ok: true,
        mode: previous.mode,
        data: { testMode: previous.data.testMode, historyRecorded: true },
      };
    }
  }
  const sent = await sendEmail({
    to: senderEmail,
    subject: reply.value.subject,
    text: reply.value.body,
    ...(attempt ? { replyKey: `reply/${id.value}/${attempt}` } : {}),
  });
  if (!sent.ok) return sent;
  // Delivery (or a sandbox preview) has already succeeded. A History failure
  // must not invite the officer to send the same draft again.
  //
  // The audit records that a reply went out and to which domain, not the
  // sender's full address: admin_audit_log is readable by every admin with
  // the section, so a citizen's personal email has no business being copied
  // into it. Correlating the send to the exact address is the mail provider's
  // job, and the message id already ties the entry to the sender row.
  try {
    await getAdminStore().appendAudit(
      "message.reply",
      "message",
      id.value,
      null,
      {
        to: senderEmailDomain(senderEmail),
        subject: reply.value.subject,
        ...(attempt ? { replyAttempt: attempt } : {}),
      },
      guarded.data,
    );
  } catch {
    return { ...sent, data: { ...sent.data, historyRecorded: false } };
  }
  return { ...sent, data: { ...sent.data, historyRecorded: true } };
}

/**
 * Domain of a reply target, for the audit trail only. A citizen's local part
 * is personal data, so the audit keeps just enough to show where a reply was
 * delivered without copying the address itself.
 */
function senderEmailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 0) return "";
  return email.slice(at + 1).toLowerCase();
}
