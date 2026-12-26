import {
  ACTIVITY_PREVIEW_ROWS,
  AttentionList,
  DashboardTitle,
  RecentChanges,
  SpendingBars,
  UpcomingMeetings,
  buildAttention,
  dashboardPeriodLabel,
  dashboardSectionVisibility,
  formatDashboardDateLine,
  greetingLine,
  hasLoggedExpenses,
  resolveRecentRows,
  selectUpcomingMeetings,
  spendingByCategory,
} from "@/components/admin/dashboard";
import { Surface } from "@/components/admin/ui/surface";
import { unstable_rethrow } from "next/navigation";
import { isIsoDate, manilaTodayISO, pickCurrentTerm } from "@/domain/terms";
import { adminReader } from "@/server/admin/reader";
import { filterAuditByAccess } from "@/server/admin/dashboard";
import { requireAdminSection } from "@/server/admin/permissions";
import { clearanceReleaseAvailable } from "@/server/clearance/installed-runtime";
import "../../../styles/admin-page-dashboard.css";

/** Audit rows to read; the feed shows this many after filtering. */
const AUDIT_WINDOW = 200;
const AUDIT_FEED_ROWS = 50;

// Keep unavailable reads distinct from a successful empty result. Never swallow
// a Next redirect, notFound or other framework control-flow exception.
async function readCard<T>(read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    unstable_rethrow(error);
    return undefined;
  }
}

export default async function AdminDashboardPage() {
  const access = await requireAdminSection("dashboard");
  const reader = adminReader.for(access);
  const now = new Date();
  const visibility = dashboardSectionVisibility(access.sections);
  const dashboardOnly =
    !access.isSuperAdmin && access.sections.length === 1 && access.sections[0] === "dashboard";
  // Fetch only permitted sections; unpermitted sections stay hidden.
  // Audit is filtered to the officer's sections so no other tab leaks.
  const showRecords = access.sections.includes("records");
  const { showMeetings, showSpending } = visibility;
  const showPayments = access.sections.includes("payments");
  // The Excuses tab and its decision API both require Event attendance.
  const showExcuses = access.sections.includes("event-attendance");
  const clearanceOnly =
    !access.isSuperAdmin &&
    access.sections.includes("clearance") &&
    access.sections.every((section) => section === "dashboard" || section === "clearance");
  const needsTerm = showRecords || showMeetings || showSpending || showPayments || showExcuses;
  const messagesRead = access.sections.includes("messages") ? readCard(reader.listMessages) : [];
  const auditRead = readCard(() => reader.listAudit(AUDIT_WINDOW, true));
  const term = await readCard(reader.getCurrentTerm);

  // The resolver also accepts a published term selected by date without a current flag.
  const reviewTerm =
    typeof term?.id === "string" &&
    term.id.trim() &&
    (!term.publicationStatus || term.publicationStatus === "published") &&
    isIsoDate(term.startsOn) &&
    isIsoDate(term.endsOn) &&
    term.startsOn <= term.endsOn
      ? pickCurrentTerm([term], manilaTodayISO(now))
      : null;

  // Meetings still resolve the current term internally. Recheck after all
  // reads, including slow activity, before offering current-term deep links.
  const [messages, rawAudit, records, meetings, expenses, funds, payment, excuseCode] =
    await Promise.all([
      messagesRead,
      auditRead,
      term && showRecords ? readCard(() => reader.listRecords(term.id)) : [],
      term && showMeetings ? readCard(reader.listMeetings) : [],
      term && showSpending ? readCard(() => reader.listExpenses(true, term.id)) : [],
      term && showSpending ? readCard(() => reader.getFundsSummary(term.id)) : null,
      reviewTerm && showPayments
        ? readCard(async () => {
            const { pendingPaymentForTerm } = await import("@/server/payments/store");
            return pendingPaymentForTerm(reviewTerm);
          })
        : null,
      reviewTerm && showExcuses
        ? readCard(async () => {
            const { pendingExcuseEventCode } = await import("@/server/event-attendance/excuses");
            return pendingExcuseEventCode(reviewTerm);
          })
        : null,
    ]);
  const confirmed = term && needsTerm ? await readCard(reader.getCurrentTerm) : term;
  const termChanged =
    term &&
    confirmed !== undefined &&
    (term.id !== confirmed?.id ||
      term.updatedAt !== confirmed?.updatedAt ||
      term.isCurrent !== confirmed?.isCurrent ||
      term.isPublished !== confirmed?.isPublished ||
      term.publicationStatus !== confirmed?.publicationStatus ||
      term.startsOn !== confirmed?.startsOn ||
      term.endsOn !== confirmed?.endsOn);
  const currentTerm = termChanged ? undefined : confirmed;
  const period = termChanged
    ? "The current term changed"
    : currentTerm === undefined
      ? "Current term unavailable"
      : dashboardPeriodLabel(currentTerm, "No current term is set");
  const missing = [
    !messages && "Messages",
    showRecords && (!records || !currentTerm) && "Records",
    showSpending && (!expenses || !currentTerm) && "Expenses",
    showPayments && (!currentTerm || !reviewTerm || payment === undefined) && "Payments",
    showExcuses && (!currentTerm || !reviewTerm || excuseCode === undefined) && "Event attendance",
  ].filter((source): source is string => !!source);
  const retry =
    currentTerm === undefined ||
    missing.length > 0 ||
    !meetings ||
    funds === undefined ||
    !rawAudit;
  const upcoming = selectUpcomingMeetings(currentTerm && meetings ? meetings : [], now);
  const attention = buildAttention({
    messages: messages ?? [],
    records: currentTerm && records ? records : [],
    expenses: currentTerm && expenses ? expenses : [],
    pendingPayment: currentTerm ? payment : null,
    pendingExcuseCode: currentTerm ? excuseCode : null,
  });

  // History spans terms. A current receipt, record ID or slug may belong to
  // someone else's historical item. Only use labels from the audit itself.
  const audit = filterAuditByAccess(rawAudit ?? [], access).slice(0, AUDIT_FEED_ROWS);
  const recentAll = resolveRecentRows(audit, new Map(), now.getTime(), {
    viewerEmail: access.email,
    viewerName: access.displayName,
  });
  const recentRows = recentAll.slice(0, ACTIVITY_PREVIEW_ROWS);
  const greeting = greetingLine(access.displayName, now);

  return (
    <div className="dash">
      <DashboardTitle />
      <p className="dash-greeting" data-tour="dashboard-welcome">
        <span className="dash-greeting__line">{greeting}</span>
        <span className="dash-greeting__date">
          {formatDashboardDateLine(now, "")} ·{" "}
          <span className="dash-greeting__period">{period}</span>
        </span>
      </p>
      {retry ? (
        <form action="/admin" method="get">
          <span role="status">Some dashboard information is unavailable. </span>
          <button className="dash-head-link" type="submit">
            Reload dashboard
          </button>
        </form>
      ) : null}
      <div className="dash-grid">
        <div className={visibility.showMeetings ? "dash-todo" : "dash-todo dash-span-full"}>
          <AttentionList
            items={attention.items}
            dashboardOnly={dashboardOnly}
            missing={missing}
            showPayments={showPayments}
            showExcuses={showExcuses}
            signingDesk={clearanceOnly ? clearanceReleaseAvailable() : undefined}
          />
        </div>
        {visibility.showMeetings ? (
          <div className="dash-meetings">
            <UpcomingMeetings
              meetings={upcoming.slice(0, 3)}
              totalCount={upcoming.length}
              unavailable={!meetings || !currentTerm}
            />
          </div>
        ) : null}
        {visibility.showSpending ? (
          <div className="dash-spending">
            <SpendingBars
              rows={spendingByCategory(expenses ?? [], currentTerm ?? null)}
              balanceCents={currentTerm && funds ? funds.availableCents : null}
              hasLoggedExpenses={hasLoggedExpenses(expenses ?? [])}
              unavailable={!expenses || currentTerm === undefined}
              termScoped
              hasCurrentTerm={!!currentTerm}
            />
          </div>
        ) : null}
        <div className={visibility.showSpending ? "dash-activity" : "dash-activity dash-span-full"}>
          {!rawAudit ? (
            <Surface header={{ title: "Recent activity" }}>
              <p className="dash-quiet" role="status">
                Recent activity is temporarily unavailable.
              </p>
            </Surface>
          ) : (
            <RecentChanges rows={recentRows} all={recentAll} />
          )}
        </div>
      </div>
    </div>
  );
}
