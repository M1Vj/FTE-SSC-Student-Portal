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
  meetingTitle,
  resolveRecentRows,
  selectUpcomingMeetings,
  spendingByCategory,
} from "@/components/admin/dashboard";
import { Surface } from "@/components/admin/ui/surface";
import { fixtureRepository } from "@/domain/repository";
import { adminReader } from "@/server/admin/reader";
import { filterAuditByAccess } from "@/server/admin/dashboard";
import { requireAdminSection } from "@/server/admin/permissions";
import "../../../styles/admin-page-dashboard.css";

/** Audit rows to read; the feed shows this many after filtering. */
const AUDIT_WINDOW = 200;
const AUDIT_FEED_ROWS = 50;

export default async function AdminDashboardPage() {
  const access = await requireAdminSection("dashboard");
  const reader = adminReader.for(access);
  const now = new Date();
  const visibility = dashboardSectionVisibility(access.sections);
  const dashboardOnly =
    !access.isSuperAdmin && access.sections.length === 1 && access.sections[0] === "dashboard";
  // Fetch only permitted sections; unpermitted sections stay hidden.
  // Audit is filtered to the officer's sections so no other tab leaks.
  const [
    messages,
    projects,
    expenses,
    records,
    meetings,
    funds,
    org,
    officers,
    rawAudit,
    currentTerm,
  ] = await Promise.all([
    access.sections.includes("messages") ? reader.listMessages() : Promise.resolve([]),
    access.sections.includes("projects") ? reader.listProjects() : Promise.resolve([]),
    access.sections.includes("finances") ? reader.listExpenses() : Promise.resolve([]),
    access.sections.includes("records") ? reader.listRecords() : Promise.resolve([]),
    access.sections.includes("meetings") ? reader.listMeetings() : Promise.resolve([]),
    access.sections.includes("finances")
      ? reader.getFundsSummary()
      : Promise.resolve({ availableCents: 0 }),
    fixtureRepository.getOrg(),
    access.sections.includes("officers") ? reader.listOfficers() : Promise.resolve([]),
    // A wider window than the block shows, so a restricted officer whose newest
    // entries are all off-limits still gets permitted ones instead of an empty
    // feed. The feed still renders at most AUDIT_FEED_ROWS rows after filtering.
    reader.listAudit(AUDIT_WINDOW, true).catch(() => null),
    reader.getCurrentTerm(),
  ]);
  const period = dashboardPeriodLabel(currentTerm, org.period);
  // Filter first, then take the window, so the feed is never short because a
  // busy neighbour's entries crowded out the ones this officer may read.
  const audit = filterAuditByAccess(rawAudit ?? [], access).slice(0, AUDIT_FEED_ROWS);
  const upcoming = selectUpcomingMeetings(meetings, now);
  const attention = buildAttention({
    messages,
    records,
    expenses,
  });
  const names = new Map<string, string>();
  for (const project of projects) {
    names.set(`project:${project.id}`, project.name);
    if (project.slug) names.set(`project:${project.slug}`, project.name);
  }
  for (const expense of expenses) {
    names.set(`expense:${expense.receipt}`, expense.description);
  }
  for (const record of records) {
    names.set(`record:${record.id}`, record.title);
    names.set(`official_record:${record.id}`, record.title);
  }
  for (const item of meetings) {
    names.set(`meeting:${item.id}`, meetingTitle(item));
  }
  const actorNames = new Map<string, string>();
  for (const officer of officers) {
    names.set(`officer:${officer.id}`, officer.name);
    const email = (officer.email ?? "").trim().toLowerCase();
    if (email && !actorNames.has(email)) actorNames.set(email, officer.name);
  }
  for (const item of messages) {
    names.set(`message:${item.id}`, "a message");
  }
  const viewer = { email: access.email, displayName: access.displayName };
  const recentAll = resolveRecentRows(audit, names, now.getTime(), {
    viewerEmail: viewer.email,
    viewerName: viewer.displayName,
    actorNames,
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
      <div className="dash-grid">
        <div className={visibility.showMeetings ? "dash-todo" : "dash-todo dash-span-full"}>
          <AttentionList items={attention.items} dashboardOnly={dashboardOnly} />
        </div>
        {visibility.showMeetings ? (
          <div className="dash-meetings">
            <UpcomingMeetings meetings={upcoming.slice(0, 3)} totalCount={upcoming.length} />
          </div>
        ) : null}
        {visibility.showSpending ? (
          <div className="dash-spending">
            <SpendingBars
              rows={spendingByCategory(expenses, currentTerm)}
              balanceCents={funds.availableCents}
              hasLoggedExpenses={hasLoggedExpenses(expenses)}
              termScoped
              hasCurrentTerm={currentTerm !== null}
            />
          </div>
        ) : null}
        <div className={visibility.showSpending ? "dash-activity" : "dash-activity dash-span-full"}>
          {rawAudit === null ? (
            <Surface
              header={{
                title: "Recent activity",
                help: "dashboard.activity",
                end: (
                  <form action="/admin" method="get">
                    <button className="dash-head-link" type="submit">
                      Reload dashboard
                    </button>
                  </form>
                ),
              }}
              tourTarget="dashboard-activity"
            >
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
