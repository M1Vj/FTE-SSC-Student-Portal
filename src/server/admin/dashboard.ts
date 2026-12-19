import "server-only";

import type { AdminAccess, AdminSection } from "./permissions";
import { getAdminStore } from "./get-store";
import { getTermFinance } from "./finance";
import type { AdminStore, AuditEntry } from "./store";

export type DashboardSection =
  | "records"
  | "finances"
  | "messages"
  | "officers"
  | "projects"
  | "meetings"
  | "events"
  | "super";

export function sectionForAuditEntry(
  entry: Pick<AuditEntry, "action" | "entityType">,
): DashboardSection | null {
  const action = entry.action.toLowerCase();
  const type = entry.entityType.toLowerCase();
  if (
    action.startsWith("account") ||
    type === "account" ||
    action.includes("email") ||
    action.includes("admin_setting")
  ) {
    return "super";
  }
  if (action.startsWith("expense") || type === "expense" || type === "term_funds")
    return "finances";
  if (action.startsWith("record") || type === "official_record" || type === "record")
    return "records";
  if (action.startsWith("meeting") || type === "meeting") return "meetings";
  if (action.startsWith("message") || type === "message") return "messages";
  if (action.startsWith("project") || type === "project") return "projects";
  if (action.startsWith("event") || type === "event" || type === "events") return "events";
  if (action.startsWith("officer") || type === "officer") return "officers";
  if (action.startsWith("term") || action.startsWith("site_setting") || type === "term")
    return "super";
  return null;
}

export function filterAuditByAccess<T extends Pick<AuditEntry, "action" | "entityType">>(
  entries: readonly T[],
  access: AdminAccess,
): T[] {
  return entries.filter((entry) => {
    const section = sectionForAuditEntry(entry);
    if (section === null) return access.isSuperAdmin;
    if (section === "super") return access.isSuperAdmin;
    return access.sections.includes(section);
  });
}

export function canReadSuperAdminData(access: AdminAccess): boolean {
  return access.isSuperAdmin;
}

export type DashboardData = {
  sections: AdminSection[];
  counts: Partial<Record<"records" | "messages" | "officers" | "projects", number>>;
  finance: Awaited<ReturnType<typeof getTermFinance>> | null;
  unreadMessages: number | null;
  messages: Awaited<ReturnType<AdminStore["listMessages"]>> | null;
  officers: { id: string; name: string }[] | null;
  activity: AuditEntry[];
};

export async function getDashboardData(access: AdminAccess): Promise<DashboardData> {
  const store = getAdminStore();
  const counts: DashboardData["counts"] = {};
  let finance: DashboardData["finance"] = null;
  let unreadMessages: number | null = null;
  let messages: DashboardData["messages"] = null;
  let officers: DashboardData["officers"] = null;

  if (access.sections.includes("records")) {
    const records = await store.listRecords();
    counts.records = records.length;
  }
  if (access.sections.includes("projects")) {
    const projects = await store.listProjects();
    counts.projects = projects.length;
  }
  if (access.sections.includes("finances")) {
    finance = await getTermFinance();
  }
  if (access.sections.includes("messages")) {
    const rows = await store.listMessages();
    messages = rows;
    counts.messages = rows.length;
    unreadMessages = rows.filter((message) => message.status === "New").length;
  }
  if (access.sections.includes("officers")) {
    const rows = await store.listOfficers();
    counts.officers = rows.length;
    officers = rows.map((officer) => ({ id: officer.id, name: officer.name }));
  }
  const audit = await store.listAudit(50);
  const activity = filterAuditByAccess(audit, access).slice(0, 10);
  return {
    sections: [...access.sections],
    counts,
    finance,
    unreadMessages,
    messages,
    officers,
    activity,
  };
}
