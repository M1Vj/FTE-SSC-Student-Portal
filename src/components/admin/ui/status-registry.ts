export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

export type StatusDomain =
  | "project-workflow"
  | "project-visibility"
  | "event"
  | "expense"
  | "record"
  | "meeting"
  | "message"
  | "officer-access"
  | "term";

type StatusEntry = { label: string; tone: StatusTone };

const REGISTRY: Record<string, StatusEntry> = {
  "project-workflow:proposed": { label: "Proposed", tone: "warning" },
  "project-workflow:ongoing": { label: "Ongoing", tone: "info" },
  "project-workflow:completed": { label: "Completed", tone: "success" },
  "project-visibility:shown": { label: "Shown", tone: "success" },
  "project-visibility:hidden": { label: "Hidden", tone: "neutral" },
  "event:draft": { label: "Draft", tone: "neutral" },
  "event:published": { label: "Published", tone: "success" },
  "expense:draft": { label: "Draft", tone: "neutral" },
  "expense:approved": { label: "Approved", tone: "info" },
  "expense:published": { label: "Published", tone: "success" },
  "expense:voided": { label: "Voided", tone: "danger" },
  "record:draft": { label: "Draft", tone: "neutral" },
  "record:waiting": { label: "Waiting for review", tone: "warning" },
  "record:public": { label: "Public", tone: "success" },
  "record:archived": { label: "Archived", tone: "neutral" },
  "meeting:upcoming": { label: "Upcoming", tone: "info" },
  "meeting:past": { label: "Past", tone: "neutral" },
  "meeting:cancelled": { label: "Cancelled", tone: "danger" },
  "message:new": { label: "New", tone: "info" },
  "message:read": { label: "Read", tone: "neutral" },
  "message:resolved": { label: "Resolved", tone: "success" },
  "officer-access:active": { label: "Active", tone: "success" },
  "officer-access:invited": { label: "Invited", tone: "warning" },
  "officer-access:off": { label: "Off", tone: "neutral" },
  "officer-access:none": { label: "No access", tone: "neutral" },
  "term:draft": { label: "Draft", tone: "warning" },
  "term:published": { label: "Published", tone: "success" },
  "term:archived": { label: "Archived", tone: "neutral" },
};

/**
 * One registry keyed by domain + state. Page lanes resolve labels through
 * this instead of choosing tones locally. Unknown states fall back to the
 * raw state text with a neutral tone; `tone` on StatusChip stays only as a
 * compatibility escape hatch for legacy callers.
 */
export function lookupStatus(domain: string, state: string): StatusEntry | undefined {
  const key = `${domain}:${state
    .toLowerCase()
    .replace(/[^a-z]+/g, "-")
    .replace(/^-|-$/g, "")}`;
  return REGISTRY[key];
}

export function resolveStatus(domain: StatusDomain, state: string): StatusEntry {
  return lookupStatus(domain, state) ?? { label: state, tone: "neutral" };
}

/** Returns the tone for a domain/state pair. */
export function getStatusTone(domain: StatusDomain, state: string): StatusTone {
  return resolveStatus(domain, state).tone;
}
