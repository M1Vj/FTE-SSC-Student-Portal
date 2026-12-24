import { isValidAdminEmail } from "@/lib/auth/admin-email";

// Count trimmed Unicode code points like parseFeedbackInput. HTML maxLength
// counts UTF-16 units and can silently truncate pasted text.
export function feedbackIssue(name: string, email: string, message: string) {
  if (Array.from(name.trim()).length > 100)
    return { field: "name", text: "Shorten your name to 100 characters or leave it blank." };
  if (email.trim() && !isValidAdminEmail(email))
    return { field: "email", text: "Enter a full email address or leave it blank." };
  if (!message.trim()) return { field: "message", text: "Write a message before sending." };
  if (Array.from(message.trim()).length > 8000)
    return { field: "message", text: "Shorten your message to 8,000 characters." };
  return null;
}

export async function feedbackOutcome(response: Response) {
  if (response.redirected) return "unconfirmed";
  if (response.status === 429) return "rate-limited";
  if (response.status === 400) return "invalid";
  // Preserve the existing bodyless 200 acknowledgement. With a body,
  // require the API receipt even when the response has a success status.
  if (response.status === 200 && response.body === null) return "sent";
  if (response.status !== 200 && response.status !== 201) return "unconfirmed";
  const receipt: unknown = await response.json();
  return receipt && typeof receipt === "object" && "ok" in receipt && receipt.ok === true
    ? "sent"
    : "unconfirmed";
}

/** Tracks one request separately from a dialog opening or an editable draft. */
export function createFeedbackSubmissionState() {
  let draftRevision = 0;
  let viewRevision = 0;
  let pending: { draftRevision: number; viewRevision: number } | null = null;
  return {
    draftChanged() {
      draftRevision += 1;
    },
    viewChanged() {
      viewRevision += 1;
    },
    begin() {
      if (pending) return null;
      pending = { draftRevision, viewRevision };
      return pending;
    },
    settle(request: { draftRevision: number; viewRevision: number }, success: boolean) {
      if (request !== pending) return null;
      pending = null;
      const resetDraft = success && request.draftRevision === draftRevision;
      return { resetDraft, closeDialog: resetDraft && request.viewRevision === viewRevision };
    },
  };
}
