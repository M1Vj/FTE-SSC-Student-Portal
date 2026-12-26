"use client";
import { useMemo, useRef, useState } from "react";
import { money } from "@/domain/payments";
import {
  NOT_ON_ROSTER,
  reportGroupKey,
  reportGroupMatches,
  reportStudentStatus,
  sectionLabel,
  studentGroupKey,
  type ReportFilter,
  type ReportGroup,
  type ReportStatus,
  type ReportStatusLabel,
  type ReportStudent,
} from "@/domain/payments-up1";
import {
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  Dialog,
  FilterMenu,
  KeyFigures,
  KitEmptyState,
  LoadError,
  LoadingRegion,
  PageToolbar,
  PaginationBar,
  RadioGroupField,
  ScrollTable,
  SortMenu,
  StatusChip,
  Surface,
  useAnnounce,
  type StatusChipTone,
} from "@/components/admin/ui";
import { formatManila } from "@/components/payments/format";
import { collectionAction, collectionEndpoint, useCollection } from "./collection-data";
import { RosterImport } from "./roster-import";
import { importSettingsRoster } from "@/server/admin/actions/payment-settings-roster";
import { settingsRosterFingerprint, type SettingsRoster } from "@/domain/settings-roster-reuse";

type Row = ReportGroup & { key: string; offRoster: boolean };
type Show = ReportStatus | "all";
type Facet = "program" | "year";
const VERIFIED_NOTE =
  "Verified share counts students with at least one verified payment, including a half payment. Check the remaining balance before treating an order as paid in full.";
const PAGE = 50;
const dash = "—";
const share = (g: ReportGroup) => {
  const expected = g.paid + g.pending + g.notPaid;
  return expected ? Math.floor((g.paid / expected) * 100) : 0;
};
const rowLabel = (r: Row) => (r.offRoster ? "Not on roster" : sectionLabel(r));
const SHOW_OPTIONS: { value: Show; label: string }[] = [
  { value: "not_paid", label: "Not yet paid" },
  { value: "pending", label: "Pending" },
  { value: "verified", label: "Verified" },
  { value: "all", label: "Everyone" },
];
const FACETS: { key: Facet; label: string; all: string }[] = [
  { key: "program", label: "Program", all: "All programs" },
  { key: "year", label: "Year level", all: "All year levels" },
];
const STATUS_TONE: Record<ReportStatusLabel, StatusChipTone> = {
  Verified: "success",
  "Pending verification": "warning",
  "Not yet paid": "danger",
  "Paid, not on roster": "info",
};
const exportHref = (
  payableId: string,
  filter: ReportFilter,
  format: "csv" | "metadata" = "csv",
) => {
  const params = new URLSearchParams({ export: format });
  for (const [key, value] of Object.entries(filter)) if (value) params.set(key, value);
  return `${collectionEndpoint(payableId)}&${params}`;
};

export function SectionReport({
  payableId,
  onReview,
  refresh,
}: {
  payableId: string;
  onReview?: (submissionId: string) => void;
  refresh?: number;
}) {
  const { data, error, loading, reload } = useCollection(payableId, refresh);
  const announce = useAnnounce();
  const [query, setQuery] = useState(""),
    [facets, setFacets] = useState<Record<Facet, string>>({ program: "", year: "" }),
    [sort, setSort] = useState(""),
    [page, setPage] = useState(1),
    [importing, setImporting] = useState(false),
    [removing, setRemoving] = useState(false),
    [removeError, setRemoveError] = useState(""),
    [savedNotice, setSavedNotice] = useState(""),
    [open, setOpen] = useState<Row | null>(null),
    [show, setShow] = useState<Show>("all"),
    [studentPage, setStudentPage] = useState(1);
  const rosterButton = useRef<HTMLButtonElement>(null);
  const report = data?.report;
  const hasRoster = !!data && data.roster.length > 0;
  const sortValue = hasRoster ? sort || "share" : "name";
  const filter: ReportFilter = { query, ...facets };
  const downloadActions = [
    { label: "Download report CSV", href: exportHref(payableId, filter), download: true },
    {
      label: "Download report metadata (JSON)",
      href: exportHref(payableId, filter, "metadata"),
      download: true,
    },
  ];
  const filtering = !!(query.trim() || facets.program || facets.year);
  const sections = useMemo(() => {
    if (!report) return [];
    return report.groups
      .filter((g) => reportGroupMatches(g, { query, ...facets }))
      .sort((a, b) =>
        sortValue === "share"
          ? share(a) - share(b)
          : sortValue === "unpaid"
            ? b.notPaid - a.notPaid
            : sectionLabel(a).localeCompare(sectionLabel(b)),
      )
      .map((g): Row => ({ ...g, key: reportGroupKey(g), offRoster: false }));
  }, [report, query, facets, sortValue]);
  const off = report?.offRoster;
  const rows: Row[] =
    off && off.paid + off.pending > 0 && !filtering
      ? [
          ...sections,
          {
            program: "",
            year: "",
            notPaid: 0,
            ...off,
            key: NOT_ON_ROSTER,
            offRoster: true,
          },
        ]
      : sections;
  if (error && !data)
    return <LoadError what="the program & year report" onRetry={() => void reload()} />;
  const totals = report?.groups.reduce(
    (t, g) => ({
      paid: t.paid + g.paid,
      pending: t.pending + g.pending,
      notPaid: t.notPaid + g.notPaid,
    }),
    { paid: 0, pending: 0, notPaid: 0 },
  );
  const closed = !!data?.payable.closedOutAt;
  const imported = data?.audit.findLast((e) => e.action === "roster");
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE));
  const currentPage = Math.min(page, pageCount);
  const visible = rows.slice((currentPage - 1) * PAGE, currentPage * PAGE);
  const inSection =
    open && report ? report.students.filter((s) => studentGroupKey(report, s) === open.key) : [];
  const students = inSection.filter((s) => show === "all" || s.status === show);
  const studentPages = Math.max(1, Math.ceil(students.length / PAGE));
  const shownStudents = students.slice((studentPage - 1) * PAGE, studentPage * PAGE);
  const canReview =
    !!onReview && shownStudents.length > 0 && shownStudents.every((s) => s.submissionId);
  const facetOptions = (key: Facet) => {
    const counts = new Map<string, number>();
    for (const g of report?.groups ?? [])
      if (g[key]) counts.set(g[key], (counts.get(g[key]) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  };
  const facetGroups = FACETS.map((f) => ({ ...f, options: facetOptions(f.key) })).filter(
    (f) => f.options.length > 0,
  );
  function setFacet(key: Facet, value: string) {
    setFacets((current) => ({ ...current, [key]: value }));
    setPage(1);
  }
  function clearFilters() {
    setQuery("");
    setFacets({ program: "", year: "" });
    setPage(1);
  }
  function openSection(row: Row) {
    setShow(hasRoster && !row.offRoster && row.notPaid > 0 ? "not_paid" : "all");
    setStudentPage(1);
    setOpen(row);
  }
  function review(s: ReportStudent) {
    // Close this dialog first, then open the review: modals never nest.
    setOpen(null);
    onReview?.(s.submissionId);
  }
  function studentOpener(s: ReportStudent, label: string) {
    return !canReview && onReview && s.submissionId ? (
      <button
        type="button"
        className="adm-scroll-table__open"
        data-row-opener
        aria-label={`Review ${s.reference}`}
        onClick={() => review(s)}
      >
        {label}
      </button>
    ) : (
      label
    );
  }
  async function finishRosterImport(count: number, save: () => Promise<void>) {
    if (!data || loading || error) return "Reload the report first.";
    try {
      await save();
      setImporting(false);
      clearFilters();
      const message = `Roster imported: ${count.toLocaleString("en-US")} students.`;
      setSavedNotice((await reload(data.version + 1)) ? "" : message);
      announce(message);
      requestAnimationFrame(() => rosterButton.current?.focus());
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Couldn't import the roster.";
    }
  }
  async function importRoster(text: string, count: number) {
    if (!data) return "Reload the report first.";
    return finishRosterImport(count, async () => {
      const result = await collectionAction(payableId, data.version, "roster", { roster: text });
      if (result.records.roster.length !== count)
        throw new Error(
          "The saved roster count differs from the preview. Reload and check the roster.",
        );
    });
  }
  async function importRosterFromSettings(roster: SettingsRoster) {
    if (!data) return "Reload the report first.";
    return finishRosterImport(roster.rows.length, async () => {
      const fingerprint = await settingsRosterFingerprint(roster);
      const result = await importSettingsRoster(payableId, data.version, fingerprint).catch(() => {
        throw new Error(
          "The import could not be confirmed. Reload and check the roster before retrying.",
        );
      });
      if (!result.ok) throw new Error(result.error.message);
    });
  }
  async function removeRoster() {
    if (!data || loading || error) {
      setRemoveError("Close this dialog and reload the report first.");
      return;
    }
    setRemoveError("");
    try {
      await collectionAction(payableId, data.version, "roster", { roster: [] });
    } catch (e) {
      // Keep the specific outcome here. The shared confirmation assumes rejection means no write.
      setRemoveError(e instanceof Error ? e.message : "Check the current roster before retrying.");
      return;
    }
    clearFilters();
    setSort("");
    setSavedNotice((await reload(data.version + 1)) ? "" : "Roster removed.");
    setRemoving(false);
    setOpen(null);
    announce("Roster removed.");
    requestAnimationFrame(() => rosterButton.current?.focus());
  }
  return (
    <div className="pay-admin-stack">
      {error && data && (
        <div role="alert" className="pay-admin-note pay-admin-note--locked pay-admin-refresh">
          <p>{savedNotice} Couldn&apos;t refresh. Totals and records may be out of date.</p>
          <Button size="sm" loading={loading} onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      )}
      {data && <p className="pay-admin-hint">{VERIFIED_NOTE}</p>}
      <KeyFigures
        items={[
          ...(hasRoster ? [{ label: "Expected payers", value: String(data.roster.length) }] : []),
          {
            label: hasRoster ? "Verified on roster" : "Verified students",
            value: totals ? String(totals.paid) : "…",
          },
          {
            label: hasRoster ? "Pending on roster" : "Pending students",
            value: totals ? String(totals.pending) : "…",
          },
          ...(hasRoster
            ? [
                {
                  label: "Not yet paid",
                  value: String(totals?.notPaid ?? 0),
                  ...(totals?.notPaid ? { tone: "danger" as const } : {}),
                },
                { label: "Paid, not on roster", value: String(off?.paid ?? 0) },
                { label: "Pending, not on roster", value: String(off?.pending ?? 0) },
              ]
            : []),
        ]}
      />
      {data && (
        <Card
          title="Expected payer roster"
          actions={
            closed ? undefined : (
              <div className="pay-admin-roster-actions">
                <Button
                  ref={rosterButton}
                  disabled={error || loading}
                  onClick={() => setImporting(true)}
                >
                  {hasRoster ? "Replace roster" : "Import roster"}
                </Button>
                {hasRoster && (
                  <Button
                    variant="ghost"
                    disabled={error || loading}
                    onClick={() => {
                      setRemoveError("");
                      setRemoving(true);
                    }}
                  >
                    Remove roster
                  </Button>
                )}
              </div>
            )
          }
        >
          <p>
            {hasRoster
              ? `${data.roster.length} students${imported ? ` · imported ${formatManila(imported.at)} by ${imported.actor}` : ""}`
              : "No roster yet. Import a list of expected payers to see who hasn't paid."}
          </p>
          {closed && <p>Roster is locked because this collection is closed out.</p>}
        </Card>
      )}
      {!data || !report ? (
        <LoadingRegion label="Loading program & year report" />
      ) : report.groups.length === 0 && rows.length === 0 ? (
        <>
          <PageToolbar secondaryActions={downloadActions} />
          <KitEmptyState
            variant="true-empty"
            title="No payments yet"
            body="Program & year groups appear here after students submit payments. Import a roster to also see who hasn't paid."
          />
        </>
      ) : (
        <>
          <PageToolbar
            resultCount={rows.length}
            search={{
              label: "Search programs and years",
              placeholder: "Find a program or year",
              value: query,
              onChange: (value) => {
                setQuery(value);
                setPage(1);
              },
            }}
            filter={
              facetGroups.length > 0 ? (
                <FilterMenu
                  groups={facetGroups.map((f) => ({
                    id: `pay-report-${f.key}`,
                    label: f.label,
                    type: "radio" as const,
                    value: facets[f.key],
                    defaultValue: "",
                    options: [
                      { value: "", label: f.all },
                      ...f.options.map(([value, count]) => ({ value, label: value, count })),
                    ],
                    onChange: (value: string | string[]) => setFacet(f.key, String(value)),
                  }))}
                  onClear={() => {
                    setFacets({ program: "", year: "" });
                    setPage(1);
                  }}
                />
              ) : undefined
            }
            activeFilters={FACETS.filter((f) => facets[f.key]).map((f) => ({
              key: f.key,
              label: `${f.label}: ${facets[f.key]}`,
              onRemove: () => setFacet(f.key, ""),
            }))}
            onClearAll={clearFilters}
            sort={
              <SortMenu
                value={sortValue}
                onChange={setSort}
                options={[
                  ...(hasRoster
                    ? [
                        { value: "share", label: "Lowest verified share first" },
                        { value: "unpaid", label: "Most not yet paid" },
                      ]
                    : []),
                  { value: "name", label: "Program A–Z" },
                ]}
              />
            }
            secondaryActions={downloadActions}
          />
          <Surface
            label="Programs and years"
            variant="list"
            header={{ title: `Programs & years (${sections.length})` }}
          >
            <ScrollTable
              caption="Payments by program and year"
              rows={visible}
              rowKey={(r) => r.key}
              rowLabel={(r) => `Open ${rowLabel(r)} students`}
              onRowOpen={openSection}
              columns={[
                {
                  key: "group",
                  header: "Program & year",
                  render: rowLabel,
                },
                {
                  key: "expected",
                  header: "Expected",
                  align: "end",
                  render: (r) =>
                    hasRoster && !r.offRoster ? r.paid + r.pending + r.notPaid : dash,
                },
                {
                  key: "verified",
                  header: "Verified students",
                  align: "end",
                  render: (r) => r.paid,
                },
                {
                  key: "pending",
                  header: "Pending students",
                  align: "end",
                  render: (r) => r.pending,
                },
                {
                  key: "unpaid",
                  header: "Not yet paid",
                  align: "end",
                  render: (r) => (hasRoster && !r.offRoster ? r.notPaid : dash),
                },
                {
                  key: "share",
                  header: "Verified share",
                  align: "end",
                  render: (r) => (hasRoster && !r.offRoster ? `${share(r)}%` : dash),
                },
                {
                  key: "value",
                  header: "Verified amount",
                  align: "end",
                  render: (r) => money(r.verifiedCents),
                },
              ]}
              mobile={{
                primary: rowLabel,
                meta: (r) =>
                  `${r.paid} verified · ${r.pending} pending${hasRoster && !r.offRoster ? ` · ${r.notPaid} not yet paid` : ""}`,
                trailing: (r) =>
                  hasRoster && !r.offRoster
                    ? `${share(r)}% verified`
                    : `Verified ${money(r.verifiedCents)}`,
              }}
              emptyState={
                <KitEmptyState
                  variant="no-matches"
                  embedded
                  title="No groups match"
                  body="Try another search or clear the filters."
                  action={<Button onClick={clearFilters}>Clear search and filters</Button>}
                />
              }
            />
          </Surface>
          <PaginationBar
            page={currentPage}
            pageCount={pageCount}
            total={rows.length}
            pageSize={PAGE}
            onPageChange={setPage}
          />
        </>
      )}
      {open && report && (
        <Dialog
          open
          onOpenChange={(next) => !next && setOpen(null)}
          title={rowLabel(open)}
          size="lg"
          footer={
            <>
              <ButtonLink
                download
                prefetch={false}
                href={exportHref(payableId, { group: open.key })}
              >
                Download this group (CSV)
              </ButtonLink>
              <ButtonLink
                variant="ghost"
                href={exportHref(payableId, { group: open.key }, "metadata")}
                download
                prefetch={false}
              >
                Download this group metadata (JSON)
              </ButtonLink>
            </>
          }
        >
          <div className="pay-admin-stack">
            <p className="pay-admin-hint">{VERIFIED_NOTE}</p>
            <RadioGroupField
              name="pay-section-show"
              label="Show"
              variant="segmented"
              value={show}
              options={SHOW_OPTIONS}
              onChange={(e) => {
                setShow(e.target.value as Show);
                setStudentPage(1);
              }}
            />
            <ScrollTable
              caption={`Students in ${rowLabel(open)}`}
              scrollMode="dialog"
              rows={shownStudents}
              rowKey={(s) => s.studentId}
              rowLabel={(s) => `Review ${s.reference}`}
              onRowOpen={canReview ? review : undefined}
              columns={[
                { key: "id", header: "Student ID", render: (s) => studentOpener(s, s.studentId) },
                { key: "name", header: "Name", render: (s) => s.name },
                {
                  key: "status",
                  header: "Status",
                  render: (s) => <StudentStatus label={reportStudentStatus(report, s)} />,
                },
                { key: "code", header: "PAY code", render: (s) => s.reference || dash },
              ]}
              mobile={{
                primary: (s) => studentOpener(s, s.name),
                meta: (s) => (s.reference ? `${s.studentId} · ${s.reference}` : s.studentId),
                trailing: (s) => <StudentStatus label={reportStudentStatus(report, s)} />,
              }}
              emptyState={
                <KitEmptyState
                  variant="no-matches"
                  embedded
                  title="No students in this view"
                  body="Choose another Show option."
                />
              }
            />
            <PaginationBar
              page={studentPage}
              pageCount={studentPages}
              total={students.length}
              pageSize={PAGE}
              onPageChange={setStudentPage}
            />
          </div>
        </Dialog>
      )}
      {data && importing && (
        <RosterImport
          open={importing}
          onOpenChange={setImporting}
          current={data.roster}
          onImport={importRoster}
          onImportSettings={importRosterFromSettings}
        />
      )}
      <ConfirmDialog
        open={removing}
        onOpenChange={(next) => {
          setRemoving(next);
          // Native close restores the removed trigger after the mutation's first frame.
          if (!next && !hasRoster) requestAnimationFrame(() => rosterButton.current?.focus());
        }}
        title="Remove the roster?"
        description="Not-yet-paid lists will disappear. Payments are not affected."
        confirmLabel="Remove roster"
        danger
        onConfirm={removeRoster}
      >
        {removeError && (
          <p role="alert" className="pay-error">
            {removeError}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

function StudentStatus({ label }: { label: ReportStatusLabel }) {
  return <StatusChip tone={STATUS_TONE[label]}>{label}</StatusChip>;
}
