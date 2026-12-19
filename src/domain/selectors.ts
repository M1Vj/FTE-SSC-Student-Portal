import {
  ADMIN_RECORDS,
  EXPENSES,
  FUNDS,
  MESSAGES,
  OFFICERS,
  OFFICIAL_RECORDS,
  PROJECTS,
  REPORTS,
  type MessageStatus,
  type ProjectStatus,
  type PublicationStatus,
} from "./fixture";
import type { FundsSnapshot, TermExpense } from "./public-board";
import { isPublicSpentNote, publicAvailableCents } from "./public-funds";

/** Legacy callers may still provide the original opening/spent/available shape. */
type LegacyFundsSnapshot = Readonly<{
  openingCents: number;
  spentCents: number;
  availableCents: number;
}>;
type PublicFundsInput = FundsSnapshot | LegacyFundsSnapshot;
type ExpenseAmount = Pick<TermExpense, "amountCents">;

export function totalExpenseCents(expenses: readonly ExpenseAmount[] = EXPENSES): number {
  return expenses.reduce((total, expense) => total + expense.amountCents, 0);
}

export function calculatedBalanceCents(
  funds: PublicFundsInput = FUNDS,
  expenses: readonly ExpenseAmount[] = EXPENSES,
): number | undefined {
  if ("inflowCents" in funds) {
    if (
      funds.openingCents === null ||
      funds.inflowCents === null ||
      funds.outflowCents === null ||
      funds.committedCents === null ||
      funds.availableCents === null
    ) {
      return undefined;
    }
    return publicAvailableCents(
      funds.openingCents,
      funds.inflowCents,
      funds.spentOverrideCents ?? totalExpenseCents(expenses),
      funds.committedCents,
    );
  }
  return funds.openingCents - totalExpenseCents(expenses);
}

export function reconcileFunds(
  funds: PublicFundsInput = FUNDS,
  expenses: readonly ExpenseAmount[] = EXPENSES,
): boolean {
  if ("inflowCents" in funds) {
    if (
      funds.openingCents === null ||
      funds.inflowCents === null ||
      funds.outflowCents === null ||
      funds.committedCents === null ||
      funds.availableCents === null
    ) {
      return false;
    }
    const outflowMatches =
      funds.spentOverrideCents === undefined
        ? funds.spentNote === undefined && totalExpenseCents(expenses) === funds.outflowCents
        : isPublicSpentNote(funds.spentNote) && funds.spentOverrideCents === funds.outflowCents;
    return outflowMatches && calculatedBalanceCents(funds, expenses) === funds.availableCents;
  }
  return (
    totalExpenseCents(expenses) === funds.spentCents &&
    calculatedBalanceCents(funds, expenses) === funds.availableCents
  );
}

export function projectsForStatus(status: ProjectStatus | "All", projects = PROJECTS) {
  return status === "All" ? projects : projects.filter((project) => project.status === status);
}

export function isProjectInteractive(projectId: string, projects = PROJECTS): boolean {
  return projects.some(
    (project) => project.id === projectId && project.published && project.details,
  );
}

export function publishedProjects(projects = PROJECTS) {
  return projects.filter((project) => project.published && project.details);
}

export function projectBySlug(slug: string, projects = PROJECTS) {
  return projects.find((project) => project.slug === slug);
}

export function categories(
  expenses: readonly Pick<TermExpense, "category">[] = EXPENSES,
): string[] {
  return ["All", ...new Set(expenses.map((expense) => expense.category))];
}

export function projectStatusCounts(projects = PROJECTS): Record<ProjectStatus, number> {
  return projects.reduce(
    (counts, project) => ({ ...counts, [project.status]: counts[project.status] + 1 }),
    { Completed: 0, Ongoing: 0, Proposed: 0 },
  );
}

export function officerCount(officers = OFFICERS): number {
  return officers.length;
}

export function publishedReports(reports = REPORTS, officialRecords = OFFICIAL_RECORDS) {
  const source = reports.length > 0 ? reports : officialRecords;
  return source.filter((report) => report.status === "Published");
}

export function messageCounts(messages = MESSAGES): Record<MessageStatus, number> {
  return messages.reduce(
    (counts, message) => ({ ...counts, [message.status]: counts[message.status] + 1 }),
    { New: 0, "In review": 0, Resolved: 0 },
  );
}

export function adminRecordStatusCounts(
  records = ADMIN_RECORDS,
): Record<PublicationStatus, number> {
  return records.reduce(
    (counts, record) => ({ ...counts, [record.status]: counts[record.status] + 1 }),
    { Published: 0, Archived: 0, Draft: 0 },
  );
}
