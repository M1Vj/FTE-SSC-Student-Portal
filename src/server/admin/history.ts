import type { HistoryEvent, HistoryKind, HistoryReadScope } from "./store";
import type { AuditEntry } from "./store";

type FieldDiff = { field: string; from: string; to: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function shortText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function trimmedReason(reason: string | null): string | null {
  if (typeof reason !== "string") return null;
  const trimmed = reason.trim();
  return trimmed ? trimmed : null;
}

function event(entry: AuditEntry, label: string): HistoryEvent {
  return {
    id: entry.id,
    label,
    actor: entry.actor,
    actorDisplayName: resolveActorDisplayName(entry.actor),
    at: entry.occurredAt,
    reason: entry.reason,
  };
}

/** Actor display name (DAL3c #18) with the "Unknown admin" fallback. */
export function resolveActorDisplayName(actor: string): string {
  const trimmed = typeof actor === "string" ? actor.trim() : "";
  if (!trimmed) return "Unknown admin";
  if (trimmed === "public website") return "Public website";
  const emailMatch = trimmed.includes("@") ? (trimmed.split("@")[0] ?? "") : trimmed;
  const words = emailMatch
    .replace(/[_.-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "Unknown admin";
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function statusOf(value: unknown): string | null {
  if (!isRecord(value)) return null;
  for (const key of ["status", "publication_status", "publicationStatus"]) {
    const text = shortText(value[key]);
    if (text) return text;
  }
  return null;
}

function diffFields(before: unknown, after: unknown, names: readonly string[]): FieldDiff[] {
  if (!isRecord(before) || !isRecord(after)) return [];
  const diffs: FieldDiff[] = [];
  for (const name of names) {
    const from = shortText(before[name]);
    const to = shortText(after[name]);
    if (from !== to && (from !== null || to !== null)) {
      diffs.push({ field: name, from: from ?? "—", to: to ?? "—" });
    }
  }
  return diffs;
}

function correctedLabel(kind: HistoryKind, fieldNames: readonly string[]): string {
  const labels = fieldNames.map((field) => EXPENSE_FIELD_LABELS[kind]?.[field] ?? field);
  const shown = labels.slice(0, 3).join(", ");
  return labels.length > 3 ? `Corrected: ${shown}, …` : `Corrected: ${shown}`;
}

const EXPENSE_FIELD_LABELS: Record<HistoryKind, Record<string, string>> = {
  event: {
    title: "title",
    slug: "web address",
    date: "date",
    event_date: "date",
    location: "location",
    summary: "summary",
  },
  expense: {
    amountCents: "amount",
    amount_cents: "amount",
    transactedOn: "date",
    transacted_on: "date",
    description: "description",
    category: "category",
    filePath: "receipt file",
    file_path: "receipt file",
  },
  record: {
    title: "title",
    docDate: "date",
    doc_date: "date",
    type: "type",
  },
  meeting: {
    title: "title",
    date: "date",
    timeLabel: "time",
    time_label: "time",
    location: "location",
    meetingType: "type",
    meeting_type: "type",
    agenda: "agenda",
  },
  message: { status: "status" },
  project: {
    name: "name",
    status: "status",
    summary: "summary",
    published: "visibility",
    description: "details",
    owner: "owner",
    timeline: "timeline",
  },
  officer: { active: "status" },
  // DAL3b access ledger: no field diffs, labels come from the action branch.
  // DAL3c settings ledger: same, labels come from the settings branch.
  account: {},
  settings: {},
  term: {},
};

function correctedEvent(
  kind: HistoryKind,
  entry: AuditEntry,
  before: unknown,
  after: unknown,
): HistoryEvent | null {
  const labels = EXPENSE_FIELD_LABELS[kind] ?? {};
  const watched = Object.keys(labels);
  const changed = diffFields(before, after, watched)
    .map((diff) => diff.field)
    .filter((field, index, all) => all.indexOf(field) === index);
  if (changed.length === 0) return null;
  return event(entry, correctedLabel(kind, changed));
}

function createdEvent(kind: HistoryKind, entry: AuditEntry): HistoryEvent | null {
  if (kind === "meeting" && entry.entityType === "meeting_attendance") return null;
  return event(entry, "Created");
}

function statusChangedLabel(
  kind: HistoryKind,
  entry: AuditEntry,
  before: unknown,
  after: unknown,
): HistoryEvent | null {
  const from = statusOf(before);
  const to = statusOf(after);
  if (!from || !to || from === to) return null;
  if (kind === "expense" && to === "Voided") return event(entry, "Voided");
  if (kind === "expense" && to === "Published") return event(entry, "Published");
  if (kind === "expense" && from === "Published" && to === "Approved")
    return event(entry, "Unpublished");
  return event(entry, `Status: ${from} → ${to}`);
}

function projectVisibilityEvent(
  entry: AuditEntry,
  before: unknown,
  after: unknown,
): HistoryEvent | null {
  if (!isRecord(before) || !isRecord(after)) return null;
  const wasPublic =
    before.detailsPublic === true || before.details_public === true || before.published === true;
  const isPublic =
    after.detailsPublic === true || after.details_public === true || after.published === true;
  if (wasPublic === isPublic) return null;
  return event(entry, isPublic ? "Published" : "Unpublished");
}

function officerActiveEvent(
  entry: AuditEntry,
  before: unknown,
  after: unknown,
): HistoryEvent | null {
  if (!isRecord(before) || !isRecord(after)) return null;
  if (before.active === after.active) return null;
  return event(entry, after.active === false ? "Deactivated" : "Reactivated");
}

function publicSiteTextEvent(
  entry: AuditEntry,
  before: unknown,
  after: unknown,
): HistoryEvent | null {
  if (!isRecord(before) || !isRecord(after)) return event(entry, "Public site text saved");
  const changed = Object.keys(after).filter(
    (key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]),
  );
  if (changed.length === 0) return null;
  const names = changed.slice(0, 3).map(prettifySettingKey);
  const extra = changed.length > 3 ? ` and ${changed.length - 3} more` : "";
  return event(entry, `Public site text saved: ${names.join(", ")}${extra}`);
}

function currentTermEvent(entry: AuditEntry, after: unknown): HistoryEvent | null {
  if (!isRecord(after)) return event(entry, "Current term changed");
  const label = shortText(after.label) ?? shortText(after.id) ?? shortText(after.termId);
  return event(entry, label ? `Current term changed to ${label}` : "Current term changed");
}

function prettifySettingKey(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.length > 0 ? words.join(" ") : key;
}

export function historyEntityTypes(
  kind: HistoryKind,
  scope: HistoryReadScope = "all",
): readonly string[] {
  switch (kind) {
    case "expense":
      return ["expense", "expenses"];
    case "record":
      return ["official_record", "official_records"];
    case "meeting":
      return ["meeting", "meetings", "meeting_attendance"];
    case "message":
      return ["message", "messages"];
    case "project":
      return ["project", "projects"];
    case "event":
      return ["event", "events"];
    case "officer":
      return ["officer", "officers"];
    case "account":
      return ["account", "admin_account", "admin_accounts"];
    case "settings":
      return scope === "site_text"
        ? ["site_settings"]
        : ["site_settings", "admin_settings", "academic_term", "academic_terms"];
    case "term":
      return ["academic_term", "academic_terms"];
  }
}

export function describeAuditEntry(kind: HistoryKind, entry: AuditEntry): HistoryEvent | null {
  const action = entry.action;
  const dot = action.lastIndexOf(".");
  const verb = dot >= 0 ? action.slice(dot + 1) : action;
  const before = entry.before;
  const after = entry.after;
  if (action.startsWith("document.")) {
    const document = isRecord(after) ? after : isRecord(before) ? before : {};
    const name = document.name ?? document.title;
    const item = typeof name === "string" && name ? ` ${name}` : "";
    if (verb === "insert") return event(entry, `Added document${item}`);
    if (verb === "delete") return event(entry, `Removed document${item}`);
    if (verb === "update") {
      const visible =
        document.isPublic === true ||
        document.is_public === true ||
        document.status === "Published";
      return event(entry, `Document${item}: ${visible ? "Public" : "Private"}`);
    }
  }
  if (kind === "term") {
    // Live row triggers record update; infer the lifecycle from the audited snapshots.
    if (verb === "update" && isRecord(before) && isRecord(after)) {
      const from = before.publication_status ?? before.publicationStatus;
      const to = after.publication_status ?? after.publicationStatus;
      if (from !== to && to === "archived") return event(entry, "Archived");
      if (from !== to && to === "published")
        return event(entry, from === "archived" ? "Restored" : "Published");
      const oldCurrent = before.is_current ?? before.isCurrent;
      const newCurrent = after.is_current ?? after.isCurrent;
      if (
        typeof oldCurrent === "boolean" &&
        typeof newCurrent === "boolean" &&
        oldCurrent !== newCurrent
      )
        return event(entry, "Current term changed");
    }
    const labels: Record<string, string> = {
      create: "Term added",
      insert: "Term added",
      publish: "Published",
      archive: "Archived",
      restore: "Restored",
      current: "Current term changed",
      update: "Term edited",
    };
    return event(entry, labels[verb] ?? "Term changed");
  }
  if (kind === "event") {
    if (verb === "unpublish") return event(entry, "Unpublished");
    if (verb === "correct") return event(entry, "Corrected");
  }

  if (entry.entityType === "meeting_attendance") {
    return trimmedReason(entry.reason) ? event(entry, "Corrected: attendance") : null;
  }
  // DAL3b officer-access ledger: invite / access change / re-invite.
  if (entry.entityType === "account") {
    if (verb === "invite") return event(entry, "Invited");
    if (verb === "access") return event(entry, "Access changed");
    if (verb === "resend") return event(entry, "Invite resent");
    return null;
  }
  // DAL3c #18 settings ledger: one coalesced event per public-site text
  // save, plus current-term changes. Admin-settings toggles stay quiet.
  if (entry.entityType === "site_settings" && verb === "save") {
    return publicSiteTextEvent(entry, before, after);
  }
  if (entry.entityType === "admin_settings") return null;
  if (
    (entry.entityType === "academic_term" || entry.entityType === "academic_terms") &&
    verb === "current"
  ) {
    return currentTermEvent(entry, after);
  }
  // DAL3b email reply ledger.
  if (verb === "reply") return event(entry, "Replied by email");
  if (verb === "create" || verb === "insert") {
    return createdEvent(kind, entry);
  }
  if (verb === "delete") return event(entry, "Deleted");
  if (verb === "correct") {
    // A message correction reopens a locked Resolved message, so the status
    // move is the change worth naming: "Status: Resolved → In review" says
    // what happened, where "Corrected: status" does not. Other kinds keep
    // the field-list correction label.
    if (kind === "message") {
      const reopened = statusChangedLabel(kind, entry, before, after);
      if (reopened) return reopened;
    }
    return correctedEvent(kind, entry, before, after);
  }
  if (verb === "void") return event(entry, "Voided");
  if (verb === "publish") return event(entry, "Published");
  if (verb === "status" || verb === "active") {
    if (kind === "officer") return officerActiveEvent(entry, before, after);
    return statusChangedLabel(kind, entry, before, after);
  }
  if (verb === "visibility") return projectVisibilityEvent(entry, before, after);
  if (verb === "note") return null;
  if (verb === "save") return null;

  if (verb === "update") {
    if (
      kind === "expense" &&
      isRecord(before) &&
      isRecord(after) &&
      typeof before.receipt === "string" &&
      typeof after.receipt === "string" &&
      before.receipt !== after.receipt
    ) {
      return event(entry, `Receipt number: ${before.receipt} → ${after.receipt}`);
    }
    if (kind === "officer") {
      const activeEvent = officerActiveEvent(entry, before, after);
      if (activeEvent) return activeEvent;
      if (isRecord(before) && isRecord(after)) {
        const previousRank = before.sort_order ?? before.sortOrder ?? 0;
        const rank = after.sort_order ?? after.sortOrder ?? 0;
        if (previousRank !== rank) return event(entry, `Public order: ${previousRank} → ${rank}`);
      }
    }
    if (kind === "project") {
      const visibility = projectVisibilityEvent(entry, before, after);
      if (visibility) return visibility;
    }
    if (kind === "expense" || kind === "record" || kind === "message") {
      const status = statusChangedLabel(kind, entry, before, after);
      if (status) return status;
    }
    const updateReason = typeof entry.reason === "string" ? entry.reason.trim() : "";
    if (updateReason) return correctedEvent(kind, entry, before, after);
    return null;
  }

  return null;
}
