import "server-only";

import type { MessageStatus } from "@/domain/fixture";

/**
 * Allowed message status transitions (lane DAL4).
 *
 * The inbox is a one-way pipeline: New -> In review -> Resolved, with sends
 * back (In review -> New, New -> Resolved) for ordinary triage. A Resolved
 * message is locked: reopening it is a correction, so it goes only through
 * correctEntity (Settings > Corrections on, reasoned, versioned), never
 * through the direct status write. Both stores enforce this table; the UI
 * must not offer a move the table refuses (lesson 2).
 */
export const MESSAGE_TRANSITIONS: Readonly<Record<MessageStatus, readonly MessageStatus[]>> = {
  New: ["In review", "Resolved"],
  "In review": ["New", "Resolved"],
  Resolved: [],
};

/**
 * Error text for a refused direct status move, or null when allowed.
 * Same-status moves are refused so a double submit cannot mint audit noise.
 */
export function messageTransitionError(current: MessageStatus, next: MessageStatus): string | null {
  if (current === next) return `This message is already ${current}.`;
  // Own-property read: the table is a closed literal, but a crafted status
  // string must never inherit a lookup through the prototype chain.
  if (Object.hasOwn(MESSAGE_TRANSITIONS, current) && MESSAGE_TRANSITIONS[current].includes(next))
    return null;
  if (current === "Resolved") {
    return "This message is resolved. Reopening it requires a correction with a reason.";
  }
  return `A ${current.toLowerCase()} message cannot move to ${next}.`;
}

/**
 * Error text for a refused corrections-flow status move, or null when
 * allowed. The corrections flow carries the Settings gate, a validated
 * reason and the rendered version at its head, so a locked Resolved message
 * may reopen here (to triage or back to new); only a no-op is refused.
 */
export function messageCorrectionError(current: MessageStatus, next: MessageStatus): string | null {
  if (current === next) return `This message is already ${current}.`;
  return null;
}
