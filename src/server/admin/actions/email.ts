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

/**
 * Replies to a feedback message by email (lane DAL3b). Super admin only,
 * requires allow_email_replies and a sender email on the message.
 */
export async function replyToMessageAction(
  _previous: AdminResult<{ testMode: boolean }> | null,
  formData: FormData,
): Promise<AdminResult<{ testMode: boolean }>> {
  const denied = await requireSuperAdminEmail();
  if (denied) return denied;
  const fields = parseFormData(formData, ["id", "subject", "body"]);
  if (!fields.ok) return fail("invalid_input", "Reply input is invalid.", fields.fieldErrors);
  const id = parseId(fields.value.id ?? "");
  if (!id.ok) return fail("invalid_input", "Message ID is invalid.", id.fieldErrors);
  const reply = parseReplyToMessageInput({
    subject: fields.value.subject,
    body: fields.value.body,
  });
  if (!reply.ok) return fail("invalid_input", "Reply input is invalid.", reply.fieldErrors);
  const settings = await getEmailSettings();
  if (!settings.allowEmailReplies) {
    return fail("forbidden", "Email replies are turned off in Settings.");
  }
  const senderEmail = await lookupSenderEmail(id.value);
  if (!senderEmail) {
    return fail("invalid_input", "This message has no sender email to reply to.");
  }
  const guarded = await guardMutation("admin-messages");
  if (!guarded.ok) return guarded;
  const sent = await sendEmail({
    to: senderEmail,
    subject: reply.value.subject,
    text: reply.value.body,
  });
  if (!sent.ok) return sent;
  // Lane DAL4: the reply is already delivered at this point, so an audit
  // failure must never surface as a failed send (which invites a duplicate
  // email). It is reported honestly instead: the send succeeded, its audit
  // row did not, and the officer is told to ask an administrator.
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
      { to: senderEmailDomain(senderEmail), subject: reply.value.subject },
      guarded.data,
    );
  } catch {
    return fail(
      "upstream_error",
      "The reply was sent, but its history entry could not be recorded. Ask an administrator to check the log.",
    );
  }
  return sent;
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

/**
 * Sender-email lookup for replies (lane DAL4). Delegates to the single
 * council-scoped reader in message-contacts so the reply path and the page
 * composer share one boundary: super-admin tier, messages section, exactly
 * one validated cell per call. The reply action already requires the
 * super-admin tier before reaching here.
 */
async function lookupSenderEmail(id: string): Promise<string | null> {
  return getMessageContact(id);
}
