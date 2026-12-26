import "server-only";

import { getAdminStore } from "./get-store";
import { listAdminAccounts } from "./admin-accounts";
import { getEmailSettings } from "./email";
import { filterAuditByAccess } from "./dashboard";
import { getPublicFinance, getTermFinance } from "./finance";
import { listLegacyDocumentCatalog } from "./legacy-documents";
import type { LegacyDocumentSection } from "@/domain/legacy-documents";
import type { AdminStore } from "./store";
import type { AdminAccess, AdminSection } from "./permissions";
export { meetingStatus } from "./store";

export const adminReader = {
  listEvents: (termId?: string) => getAdminStore().listEvents(termId),
  getEvent: (id: string) => getAdminStore().getAdminEvent(id),
  listMessages: () => getAdminStore().listMessages(),
  listProjects: () => getAdminStore().listProjects(),
  getProject: (slug: string) => getAdminStore().getAdminProject(slug),
  listExpenses: (includeVoided = true) => getAdminStore().listExpenses(includeVoided),
  getFundsSummary: () => getAdminStore().getFundsSummary(),
  listRecords: () => getAdminStore().listRecords(),
  listMeetings: () => getAdminStore().listMeetings(),
  listOfficers: () => getAdminStore().listOfficers(),
  listAttendanceOptions: () => getAdminStore().listAttendanceOptions(),
  getSiteSettings: () => getAdminStore().getSiteSettings(),
  listAudit: (limit: number) => getAdminStore().listAudit(limit),
  listTerms: () => getAdminStore().listTerms(),
  getCurrentTerm: () => getAdminStore().getCurrentTerm(),
  getAdminSettings: () => getAdminStore().getAdminSettings(),
  listAdminAccounts: () => listAdminAccounts(),
  getEmailSettings: () => getEmailSettings(),
  getTermFinance: (termId?: string) => getTermFinance(termId),
  getPublicFinance: (termId?: string) => getPublicFinance(termId),
  for: (access: AdminAccess) => scopedReader(access),
};

export type RecordPickerItem = { id: string; title: string; date: string };
export type ExpensePickerItem = { receipt: string; description: string };

function forbidden(section: string): Error {
  const error = new Error(`Forbidden: the ${section} section is not available.`);
  (error as NodeJS.ErrnoException).code = "forbidden";
  return error;
}

function needs(access: AdminAccess, section: AdminSection): void {
  if (!access.sections.includes(section)) throw forbidden(section);
}

function needsSuper(access: AdminAccess, what: string): void {
  if (!access.isSuperAdmin) throw forbidden(what);
}

export function scopedReader(access: AdminAccess) {
  return {
    access,
    listEvents: (termId?: string) => {
      needs(access, "events");
      return getAdminStore().listEvents(termId);
    },
    getEvent: (id: string) => {
      needs(access, "events");
      return getAdminStore().getAdminEvent(id);
    },
    listMessages: () => {
      needs(access, "messages");
      return getAdminStore().listMessages();
    },
    getMessageCorrectionSettings: async () => {
      needs(access, "messages");
      const settings = await getAdminStore().getAdminSettings({ requireCorrectionsFlag: true });
      return { allowCorrections: settings.allowCorrections === true };
    },
    listProjects: () => {
      needs(access, "projects");
      return getAdminStore().listProjects();
    },
    getProject: (slug: string) => {
      needs(access, "projects");
      return getAdminStore().getAdminProject(slug);
    },
    getProjectCorrectionSettings: async () => {
      needs(access, "projects");
      const settings = await getAdminStore().getAdminSettings();
      return { allowCorrections: settings.allowCorrections === true };
    },
    listExpenses: (includeVoided = true, termId?: string) => {
      needs(access, "finances");
      return termId === undefined
        ? getAdminStore().listExpenses(includeVoided)
        : getAdminStore().listExpenses(includeVoided, termId);
    },
    getFundsSummary: (termId?: string) => {
      needs(access, "finances");
      return termId === undefined
        ? getAdminStore().getFundsSummary()
        : getAdminStore().getFundsSummary(termId);
    },
    getPublicFunds: (termId: string) => {
      needs(access, "finances");
      return getAdminStore().getPublicFunds(termId);
    },
    getFinancesTerm: () => {
      needs(access, "finances");
      return getAdminStore().getCurrentTerm();
    },
    listLegacyDocumentCatalog: (section: LegacyDocumentSection, termId?: string) => {
      needs(access, section);
      return listLegacyDocumentCatalog(section, termId);
    },
    listRecords: (termId?: string) => {
      needs(access, "records");
      return termId === undefined
        ? getAdminStore().listRecords()
        : getAdminStore().listRecords(termId);
    },
    listMeetings: () => {
      needs(access, "meetings");
      return getAdminStore().listMeetings();
    },
    listOfficers: () => {
      needs(access, "officers");
      return getAdminStore().listOfficers();
    },
    listAttendanceOptions: () => {
      needs(access, "meetings");
      return getAdminStore().listAttendanceOptions();
    },
    getSiteSettings: () => {
      needs(access, "settings");
      return getAdminStore().getSiteSettings();
    },
    listAudit: async (limit: number, includeTombstones = false) => {
      const store = getAdminStore();
      const rows =
        includeTombstones && access.isSuperAdmin
          ? await store.listAudit(limit, true)
          : await store.listAudit(limit);
      return filterAuditByAccess(rows, access);
    },
    listTerms: () => getAdminStore().listTerms(),
    getCurrentTerm: () => getAdminStore().getCurrentTerm(),
    getAdminSettings: () => {
      needsSuper(access, "admin settings");
      return getAdminStore().getAdminSettings();
    },
    listEntityHistory: (
      kind: Parameters<AdminStore["listEntityHistory"]>[0],
      id: string,
      limit?: number,
    ) => {
      if (kind === "account" || kind === "term") needsSuper(access, "account or term history");
      else if (kind === "expense") needs(access, "finances");
      else if (kind === "record") needs(access, "records");
      else if (kind === "settings") needs(access, "settings");
      else if (kind === "meeting") needs(access, "meetings");
      else if (kind === "message") needs(access, "messages");
      else if (kind === "project") needs(access, "projects");
      else if (kind === "officer") needs(access, "officers");
      else if (kind === "event") needs(access, "events");
      return getAdminStore().listEntityHistory(
        kind,
        id,
        limit,
        kind === "settings" && !access.isSuperAdmin ? "site_text" : "all",
      );
    },
    listAdminAccounts: () => {
      needsSuper(access, "account list");
      return listAdminAccounts();
    },
    getEmailSettings: (options?: { requireReplyFlag?: boolean }) => {
      needsSuper(access, "email settings");
      return getEmailSettings(options);
    },
    getTermFinance: (termId?: string) => {
      needs(access, "finances");
      return getTermFinance(termId);
    },
    getPublicFinance: (termId?: string) => getPublicFinance(termId),
    listRecordPicker: async (): Promise<RecordPickerItem[]> => {
      needs(access, "projects");
      const rows = await getAdminStore().listRecords();
      return rows.map((row) => ({ id: row.id, title: row.title, date: row.docDate }));
    },
    listExpensePicker: async (): Promise<ExpensePickerItem[]> => {
      needs(access, "finances");
      const rows = await getAdminStore().listExpenses(false);
      return rows.map((row) => ({ receipt: row.receipt, description: row.description }));
    },
  };
}
