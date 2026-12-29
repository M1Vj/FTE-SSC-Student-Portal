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
  if (response.status === 503) return "unavailable";
  if (response.status === 400) return "invalid";
  // The route returns 201. Accept 200 only with the same explicit JSON receipt.
  if (response.status !== 201 && response.status !== 200) return "unconfirmed";
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return "unconfirmed";
  const receipt: unknown = await response.json().catch(() => null);
  return receipt !== null &&
    typeof receipt === "object" &&
    Object.keys(receipt).length === 1 &&
    "ok" in receipt &&
    receipt.ok === true
    ? "sent"
    : "unconfirmed";
}

export function feedbackRateNotice(retryAfter: string | null) {
  const seconds = retryAfter && /^\d{1,4}$/.test(retryAfter) ? Number(retryAfter) : 0;
  if (!seconds || seconds > 3600) {
    return "Too many attempts. Please try again later. Your draft is still here.";
  }
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  const delay = [
    minutes && (minutes === 1 ? "a minute" : `${minutes} minutes`),
    remainder && `${remainder} second${remainder === 1 ? "" : "s"}`,
  ]
    .filter(Boolean)
    .join(" and ");
  return {
    text: `Too many attempts. Wait ${delay} before trying again. Your draft is still here.`,
    seconds,
  };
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
