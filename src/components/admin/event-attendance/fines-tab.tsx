"use client";
import { useState } from "react";
import type { AttendanceEvent, StudentIdentity } from "@/domain/event-attendance";
import { requiredRoster, type EventExcuse } from "@/domain/event-excuses";
import {
  Button,
  ButtonLink,
  Card,
  KeyFigures,
  KitEmptyState,
  PageToolbar,
  PaginationBar,
  ScrollTable,
  StatusChip,
  Surface,
  formatMoneyDisplay,
} from "../ui";
import { formatManila, needsDecision } from "@/components/event-attendance/format";

export type FinesReport = {
  status: "PROVISIONAL" | "FINAL";
  generatedAt: string;
  reasons: string[];
  advisory?: string;
  authorityReference: string;
  rows: {
    student: StudentIdentity;
    sessionIds: string[];
    sessionsMissed: string[];
    amountCentavos: number;
  }[];
};
type Row = FinesReport["rows"][number];
const PAGE = 50;

export function FinesTab({
  event,
  fines,
  excuses,
  preparedDevices,
  serverNow,
  refreshing,
  onRefresh,
  onReviewExcuses,
  onEditSettings,
  onManageDevices,
  refreshFailed = false,
}: {
  event: AttendanceEvent;
  fines: FinesReport;
  excuses: readonly EventExcuse[];
  preparedDevices: number;
  serverNow: number;
  refreshing: boolean;
  onRefresh: () => void;
  onReviewExcuses: () => void;
  onEditSettings: () => void;
  onManageDevices: () => void;
  refreshFailed?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const fine = event.finePerAbsenceCentavos ?? 0;
  const cap = event.fineCapCentavos ?? null;
  const required = requiredRoster(event).length;

  if (fine <= 0)
    return (
      <KitEmptyState
        variant="true-empty"
        title="Fines are off for this event"
        body="Turn on fines in the attendance rules to compute them."
        action={<Button onClick={onEditSettings}>Edit fine settings</Button>}
      />
    );
  if (!event.roster.length || !required)
    return (
      <KitEmptyState
        variant="true-empty"
        title="Fines need students who must attend"
        body="Import a roster and choose who must attend."
        action={<Button onClick={onEditSettings}>Edit fine settings</Button>}
      />
    );

  const open = event.sessions.filter((s) => serverNow < Date.parse(s.closesAt));
  const waiting = excuses.filter((e) => needsDecision(e.status)).length;
  const final = fines.status === "FINAL";
  const checks = [
    open.length
      ? {
          ok: false,
          text: `Sessions still open: ${open.length} (${open
            .map((s) => `${s.title} closes ${formatManila(s.closesAt)}`)
            .join("; ")})`,
        }
      : { ok: true, text: "All sessions are closed" },
    preparedDevices
      ? {
          ok: false,
          text: `Devices prepared for offline scanning that aren't reconciled: ${preparedDevices}`,
          action: (
            <>
              {/* The scanner page is not found for drafts; Manage devices still works. */}
              {event.status !== "draft" && (
                <ButtonLink size="sm" href={`/admin/event-attendance/${event.code}/scan`}>
                  Open officer scanner
                </ButtonLink>
              )}
              <Button size="sm" onClick={onManageDevices}>
                Manage devices
              </Button>
            </>
          ),
        }
      : { ok: true, text: "All devices are reconciled" },
    waiting
      ? {
          ok: false,
          text: `Excuses or appeals waiting for a decision: ${waiting}`,
          action: (
            <Button size="sm" onClick={onReviewExcuses}>
              Review excuses
            </Button>
          ),
        }
      : { ok: true, text: "No excuses are waiting" },
  ];
  const q = search.trim().toLowerCase();
  const rows = fines.rows.filter(
    (r) =>
      !q ||
      r.student.studentId.toLowerCase().includes(q) ||
      (r.student.name ?? "").toLowerCase().includes(q),
  );
  const total = fines.rows.reduce((sum, r) => sum + r.amountCentavos, 0);
  const missed = fines.rows.reduce((sum, r) => sum + r.sessionIds.length, 0);
  const capped = (r: Row) => cap !== null && r.sessionIds.length * fine > cap;
  const amount = (r: Row) =>
    `${formatMoneyDisplay(r.amountCentavos)}${capped(r) ? " (maximum)" : ""}`;
  const label = final ? "final" : "provisional";

  return (
    <div className="ea-fines">
      <div className="ea-fines-label">
        <StatusChip tone={final ? "success" : "warning"}>{fines.status}</StatusChip>
        <p>
          {final
            ? `Final as of ${formatManila(fines.generatedAt)}.`
            : "Don't use this list for sanctions yet."}
        </p>
        <Button variant="ghost" size="sm" loading={refreshing} onClick={onRefresh}>
          Refresh
        </Button>
      </div>
      {refreshFailed && (
        <div role="alert" className="ea-provisional ea-refresh-alert">
          <p>Couldn&apos;t refresh. The status above may be out of date.</p>
          <Button size="sm" loading={refreshing} onClick={onRefresh}>
            Retry
          </Button>
        </div>
      )}
      {fines.advisory && <p role="note">{fines.advisory}</p>}
      <Card title={final ? "Checks at report time" : "What's left before this is final"}>
        {!final && fines.reasons.length > 0 && <p>{fines.reasons.join(" ")}</p>}
        <ul className="ea-fines-checks">
          {checks.map((c) => (
            <li key={c.text} className={c.ok ? "is-ok" : "is-open"}>
              <span aria-hidden="true" className="ea-fines-mark">
                {c.ok ? "✓" : "!"}
              </span>
              <span className="admin-kit-sr-only">{c.ok ? "Done:" : "Still open:"}</span>
              <span>{c.text}</span>
              {!c.ok && c.action}
            </li>
          ))}
        </ul>
      </Card>
      <KeyFigures
        items={[
          { label: "Students who must attend", value: String(required) },
          { label: "Students with fines", value: String(fines.rows.length) },
          { label: "Unexcused missed sessions", value: String(missed) },
          { label: "Total computed", value: formatMoneyDisplay(total) },
        ]}
      />
      <div className="ea-fines-settings">
        <p>
          {formatMoneyDisplay(fine)} per missed session ·{" "}
          {cap === null ? "No maximum" : `Maximum ${formatMoneyDisplay(cap)} per student`} ·
          Authority: {fines.authorityReference || "Not set"}
        </p>
        <Button variant="ghost" size="sm" onClick={onEditSettings}>
          Edit fine settings
        </Button>
      </div>
      <PageToolbar
        label="Fines tools"
        resultCount={rows.length}
        search={{
          label: "Search fines",
          placeholder: "Student ID or name",
          value: search,
          maxLength: 120,
          onChange: (v) => {
            setSearch(v);
            setPage(1);
          },
        }}
      />
      <Surface variant="list" header={{ title: `Fines (${rows.length})` }}>
        <ScrollTable<Row>
          caption="Fines"
          columns={[
            { key: "id", header: "Student ID", width: "140px", render: (r) => r.student.studentId },
            { key: "name", header: "Name", render: (r) => r.student.name ?? "—" },
            {
              key: "group",
              header: "Program & year",
              width: "180px",
              render: (r) => [r.student.program, r.student.year].filter(Boolean).join(" · ") || "—",
            },
            {
              key: "missed",
              header: "Missed sessions",
              width: "200px",
              render: (r) => r.sessionsMissed.join(", "),
            },
            { key: "amount", header: "Amount", width: "160px", align: "end", render: amount },
          ]}
          rows={rows.slice((page - 1) * PAGE, page * PAGE)}
          rowKey={(r) => r.student.studentId}
          rowLabel={(r) => `${r.student.name ?? r.student.studentId} fine`}
          rowDensity="meta"
          mobile={{
            primary: (r) => r.student.name ?? r.student.studentId,
            meta: (r) => `${r.student.studentId} · ${r.sessionsMissed.join(", ")}`,
            trailing: amount,
          }}
          emptyState={
            <KitEmptyState
              variant={q ? "no-matches" : "true-empty"}
              embedded
              title={q ? "No matching students" : "No fines"}
              body={
                q
                  ? "No fined student matches that search."
                  : "Every required student attended or was excused."
              }
            />
          }
        />
        {rows.length > PAGE && (
          <PaginationBar
            page={page}
            pageCount={Math.ceil(rows.length / PAGE)}
            total={rows.length}
            pageSize={PAGE}
            onPageChange={setPage}
          />
        )}
      </Surface>
      <div className="ea-fines-export">
        <ButtonLink
          variant="primary"
          href={`/api/admin/event-attendance?code=${encodeURIComponent(event.code)}&export=fines`}
        >
          Download fines CSV ({label})
        </ButtonLink>
        <p className="ea-hint">
          Each row of the file says PROVISIONAL or FINAL and when it was made.
        </p>
      </div>
      <p className="ea-hint">
        Fines aren&apos;t connected to Payments yet. After both features are merged, they can be
        linked to a payment collection.
      </p>
    </div>
  );
}
