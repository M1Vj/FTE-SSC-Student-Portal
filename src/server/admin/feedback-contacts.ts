import "server-only";

/**
 * Sandbox sender-email index for public feedback (lane DAL3b). The sandbox
 * message rows carry no email column, so the store records the contact here
 * keyed by message id; the live path reads sender_email from the row.
 * Null means the sender stayed anonymous.
 */
const contacts = new Map<string, string | null>();

export function recordFeedbackContact(id: string, email: string | null): void {
  contacts.set(id, email);
}

export function removeFeedbackContact(id: string): void {
  contacts.delete(id);
}

export function captureFeedbackContacts(capture: import("./sandbox-trash").SandboxTrashCapture) {
  capture.map("feedback_contacts", contacts);
}

export function readFeedbackContact(id: string): string | null {
  return contacts.get(id) ?? null;
}

/** Test-only reset for the sandbox contact index. */
export function __resetFeedbackContactsForTests(): void {
  contacts.clear();
}
