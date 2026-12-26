"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AttendanceEvent, AttendanceRecord } from "@/domain/event-attendance";
import {
  EXCUSE_STATUSES,
  isRequiredStudent,
  type EventExcuse,
  type ExcuseStatus,
} from "@/domain/event-excuses";
import {
  Button,
  KeyFigures,
  KitEmptyState,
  PageToolbar,
  PaginationBar,
  FilterMenu,
  ScrollTable,
  SortMenu,
  StatusChip,
  Surface,
  useAdminIdentity,
} from "../ui";
import { ScrollTableNoMatches } from "../ui/scroll-table";
import { EXCUSE_STATUS, needsDecision } from "@/components/event-attendance/format";
import { attendanceJson } from "@/components/event-attendance/my-attendance";
import { formatAdminDate } from "../shared/format-date";
import { ExcuseDetail, readOfficerExcuse } from "./excuse-detail";
import { CheckIcon } from "@/components/ui/icons";

const PAGE = 50;
const DEFAULT_STATUS: ExcuseStatus[] = ["Submitted", "Appealed"];
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v) => b.includes(v));
const byAge = (a: EventExcuse, b: EventExcuse) => a.createdAt.localeCompare(b.createdAt);

function approvalMessage(
  event: AttendanceEvent,
  records: readonly AttendanceRecord[],
  updated: EventExcuse,
) {
  const required = isRequiredStudent(event, updated.student);
  const outcomes = updated.sessionIds.map((id) => {
    const session = event.sessions.find((s) => s.id === id);
    if (!session) return "Removed session.";
    const present = records.some(
      (r) => r.sessionId === id && r.student.studentId === updated.student.studentId,
    );
    const status = present ? "Present" : required ? "now Excused" : "Not required";
    return `${session.title} is ${status}.`;
  });
  return `${updated.status}. ${outcomes.join(" ")}`;
}

function matchesExcuseFilters(
  e: EventExcuse,
  { search, session, file }: { search: string; session: string; file: string },
) {
  const q = search.trim().toLowerCase();
  return (
    (!q ||
      e.reference.toLowerCase().includes(q) ||
      e.student.studentId.toLowerCase().includes(q) ||
      (e.student.name ?? "").toLowerCase().includes(q)) &&
    (session === "any" || e.sessionIds.includes(session)) &&
    (file === "any" || (file === "with" ? !!e.attachment : !e.attachment))
  );
}

export function selectReviewQueue(
  list: readonly EventExcuse[],
  {
    statuses,
    search,
    session,
    file,
    exclude = [],
  }: {
    statuses: readonly string[];
    search: string;
    session: string;
    file: string;
    exclude?: readonly string[];
  },
) {
  return list
    .filter(
      (e) =>
        statuses.includes(e.status) &&
        needsDecision(e.status) &&
        matchesExcuseFilters(e, { search, session, file }) &&
        !exclude.includes(e.id),
    )
    .sort(byAge);
}

export function ExcusesTab({
  event,
  allowCorrections,
  records,
  excuses,
  deadline,
  onChange,
  onRemove,
  onCopyLink,
}: {
  event: AttendanceEvent;
  allowCorrections: boolean;
  records: readonly AttendanceRecord[];
  excuses: readonly EventExcuse[];
  deadline: string;
  onChange: (excuse: EventExcuse) => void;
  onRemove: (id: string) => void;
  onCopyLink: () => void;
}) {
  const { email } = useAdminIdentity();
  const [search, setSearch] = useState("");
  const [statuses, setStatuses] = useState<string[]>(DEFAULT_STATUS);
  const [session, setSession] = useState("any");
  const [file, setFile] = useState("any");
  const [sort, setSort] = useState("oldest");
  const [requestedPage, setPage] = useState(1);
  const [openId, setOpenId] = useState<string>();
  const [unconfirmedIds, setUnconfirmedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [queue, setQueue] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [decided, setDecided] = useState(0);
  const [statusLine, setStatusLine] = useState("");
  const [queueEnd, setQueueEnd] = useState(false);
  const reviewNextRef = useRef<HTMLButtonElement>(null);
  const queueEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The dialog and its Review next return target are gone; move focus to the end panel.
    if (queueEnd) requestAnimationFrame(() => queueEndRef.current?.focus());
  }, [queueEnd]);

  const sessionName = (id: string) =>
    event.sessions.find((s) => s.id === id)?.title ?? "Removed session";
  const rows = useMemo(() => {
    const list = excuses.filter(
      (e) => statuses.includes(e.status) && matchesExcuseFilters(e, { search, session, file }),
    );
    list.sort(byAge);
    if (sort === "newest") list.reverse();
    return list;
  }, [excuses, statuses, search, session, file, sort]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(requestedPage, pageCount);
  // A decision can remove the last match on this page. Stay on the new page if the list grows.
  if (page !== requestedPage) setPage(page);
  const pageRows = rows.slice((page - 1) * PAGE, page * PAGE);
  const counts = {
    open: excuses.filter((e) => needsDecision(e.status)).length,
    appeals: excuses.filter((e) => e.status === "Appealed").length,
    approved: excuses.filter((e) => e.status === "Approved" || e.status === "Appeal approved")
      .length,
    rejected: excuses.filter((e) => e.status === "Rejected" || e.status === "Appeal rejected")
      .length,
  };
  const current = openId ? excuses.find((e) => e.id === openId) : undefined;
  // Draft events have no student excuse form yet, so there is no link to share.
  const draft = event.status === "draft";

  const queueCandidates = (list: readonly EventExcuse[], exclude: readonly string[]) =>
    selectReviewQueue(list, { statuses, search, session, file, exclude });
  const inScopeOpen = queueCandidates(excuses, []).length;

  function startQueue(list: readonly EventExcuse[] = excuses, exclude: string[] = skipped) {
    const next = queueCandidates(list, exclude)[0];
    setQueue(true);
    setQueueEnd(!next);
    setOpenId(next?.id);
    return next;
  }

  function endLine(made: number, skips: number) {
    return `No more excuses need a decision in this view. Decided this session: ${made}. Skipped: ${skips}.`;
  }

  const reset = () => {
    setSearch("");
    setStatuses(DEFAULT_STATUS);
    setSession("any");
    setFile("any");
    setPage(1);
  };
  const activeFilters = [
    ...(!sameSet(statuses, DEFAULT_STATUS)
      ? [
          {
            key: "status",
            label: `Status: ${statuses.length === EXCUSE_STATUSES.length ? "All" : statuses.join(", ") || "None"}`,
            onRemove: () => setStatuses(DEFAULT_STATUS),
          },
        ]
      : []),
    ...(session !== "any"
      ? [
          {
            key: "session",
            label: `Session: ${sessionName(session)}`,
            onRemove: () => setSession("any"),
          },
        ]
      : []),
    ...(file !== "any"
      ? [
          {
            key: "file",
            label: `Attachment: ${file === "with" ? "With file" : "No file"}`,
            onRemove: () => setFile("any"),
          },
        ]
      : []),
  ];

  const empty = !excuses.length ? (
    <KitEmptyState
      variant="true-empty"
      embedded
      title="No excuses yet"
      body={
        draft
          ? "Students can’t submit excuses for a draft. Go back to Event attendance and select this event. Choose Edit event, set Event status to Open and save."
          : `Students submit excuses from the event link. The deadline is ${formatAdminDate(deadline, { time: true })} PHT.`
      }
    />
  ) : sameSet(statuses, DEFAULT_STATUS) && !search && session === "any" && file === "any" ? (
    <KitEmptyState
      variant="no-matches"
      embedded
      title="Nothing needs a decision"
      body="All excuses have a decision."
      action={
        <Button variant="ghost" onClick={() => setStatuses([...EXCUSE_STATUSES])}>
          Show all excuses
        </Button>
      }
    />
  ) : (
    <ScrollTableNoMatches onReset={reset} />
  );

  return (
    <div className="ea-excuses">
      <KeyFigures
        items={[
          { label: "Need a decision", value: String(counts.open) },
          { label: "Appeals waiting", value: String(counts.appeals) },
          { label: "Approved", value: String(counts.approved) },
          { label: "Rejected", value: String(counts.rejected) },
        ]}
      />
      <PageToolbar
        label="Excuse tools"
        resultCount={rows.length}
        search={{
          label: "Search excuses",
          placeholder: "Student ID, name or excuse code",
          value: search,
          debounceMs: 250,
          maxLength: 120,
          onChange: (v) => {
            setSearch(v);
            setPage(1);
          },
        }}
        filter={
          <FilterMenu
            onClear={reset}
            groups={[
              {
                id: "status",
                label: "Status",
                type: "checkbox",
                options: EXCUSE_STATUSES.map((s) => ({
                  value: s,
                  label: s,
                  count: excuses.filter((e) => e.status === s).length,
                })),
                value: statuses,
                defaultValue: DEFAULT_STATUS,
                onChange: (v) => {
                  setStatuses(Array.isArray(v) ? v : [v]);
                  setPage(1);
                },
              },
              {
                id: "session",
                label: "Session",
                type: "radio",
                options: [
                  { value: "any", label: "Any session" },
                  ...event.sessions.map((s) => ({ value: s.id, label: s.title })),
                ],
                value: session,
                defaultValue: "any",
                onChange: (v) => {
                  setSession(String(v));
                  setPage(1);
                },
              },
              {
                id: "file",
                label: "Attachment",
                type: "radio",
                options: [
                  { value: "any", label: "Any" },
                  { value: "with", label: "With file" },
                  { value: "none", label: "No file" },
                ],
                value: file,
                defaultValue: "any",
                onChange: (v) => {
                  setFile(String(v));
                  setPage(1);
                },
              },
            ]}
          />
        }
        sort={
          <SortMenu
            options={[
              { value: "oldest", label: "Oldest first" },
              { value: "newest", label: "Newest first" },
            ]}
            value={sort}
            onChange={setSort}
          />
        }
        primary={
          !excuses.length ? (
            draft ? undefined : (
              <Button variant="primary" onClick={onCopyLink}>
                Copy excuse link
              </Button>
            )
          ) : (
            <Button
              variant="primary"
              ref={reviewNextRef}
              className="ea-review-next"
              icon={<CheckIcon />}
              disabled={inScopeOpen === 0}
              aria-describedby={inScopeOpen ? undefined : "ea-review-none"}
              onClick={() => {
                setSkipped([]);
                setDecided(0);
                setStatusLine("");
                startQueue(excuses, []);
              }}
            >
              Review next
            </Button>
          )
        }
        activeFilters={activeFilters}
        onClearAll={reset}
      />
      {excuses.length > 0 && inScopeOpen === 0 && (
        <p id="ea-review-none" className="ea-hint ea-review-none">
          {counts.open > 0 ? "Nothing to review in this view" : "Nothing to review"}
        </p>
      )}
      <Surface variant="list" header={{ title: `Excuses (${rows.length})` }}>
        <ScrollTable<EventExcuse>
          caption="Excuses"
          columns={[
            {
              key: "code",
              header: "Code",
              width: "150px",
              render: (e) => <code className="ea-excuse-ref">{e.reference.slice(0, 14)}…</code>,
            },
            {
              key: "student",
              header: "Student",
              render: (e) => `${e.student.name ?? "No name"} · ${e.student.studentId}`,
            },
            {
              key: "sessions",
              header: "Sessions",
              width: "180px",
              render: (e) => e.sessionIds.map(sessionName).join(", "),
            },
            {
              key: "submitted",
              header: "Submitted",
              width: "200px",
              render: (e) => formatAdminDate(e.createdAt, { time: true }),
            },
            {
              key: "status",
              header: "Status",
              width: "150px",
              render: (e) => (
                <StatusChip tone={EXCUSE_STATUS[e.status].tone}>
                  {EXCUSE_STATUS[e.status].label}
                </StatusChip>
              ),
            },
            {
              key: "file",
              header: "File",
              width: "80px",
              render: (e) =>
                !e.attachment
                  ? "—"
                  : e.attachment.contentType === "application/pdf"
                    ? "PDF"
                    : "Image",
            },
          ]}
          rows={pageRows}
          rowKey={(e) => e.id}
          rowLabel={(e) => `Review ${e.student.studentId} · ${e.status}`}
          onRowOpen={(e) => {
            setQueue(false);
            setStatusLine("");
            setOpenId(e.id);
          }}
          rowDensity="meta"
          mobile={{
            primary: (e) => e.student.name ?? e.student.studentId,
            meta: (e) => (
              <>
                {e.student.studentId} · {e.sessionIds.map(sessionName).join(", ")} ·{" "}
                <StatusChip tone={EXCUSE_STATUS[e.status].tone}>
                  {EXCUSE_STATUS[e.status].label}
                </StatusChip>
              </>
            ),
            trailing: (e) => (e.attachment ? "File" : null),
          }}
          emptyState={empty}
        />
        {rows.length > PAGE && (
          <PaginationBar
            page={page}
            pageCount={pageCount}
            total={rows.length}
            pageSize={PAGE}
            onPageChange={setPage}
          />
        )}
      </Surface>

      <p role="status" aria-live="polite" className="ea-queue-announce admin-kit-sr-only">
        {queue && queueEnd ? endLine(decided, skipped.length) : ""}
      </p>
      {queue && queueEnd && (
        <div ref={queueEndRef} className="ea-queue-end" tabIndex={-1}>
          <p>{endLine(decided, skipped.length)}</p>
          <div className="ea-admin-actions">
            <Button onClick={() => startQueue(excuses, skipped)}>Check again</Button>
            {skipped.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => {
                  setSkipped([]);
                  startQueue(excuses, []);
                }}
              >
                Review skipped
              </Button>
            )}
            <Button
              variant="ghost"
              onClick={() => {
                setQueue(false);
                setQueueEnd(false);
              }}
            >
              Close
            </Button>
          </div>
        </div>
      )}

      {current && (
        <ExcuseDetail
          event={event}
          allowCorrections={allowCorrections}
          records={records}
          excuse={current}
          actor={email}
          statusLine={statusLine}
          unconfirmed={unconfirmedIds.has(current.id)}
          onUnconfirmedChange={(id, pending) => {
            setUnconfirmedIds((previous) => {
              const next = new Set(previous);
              if (pending) next.add(id);
              else next.delete(id);
              return next;
            });
          }}
          queue={{
            active: queue,
            skipped: skipped.length,
            onSkip: () => {
              const nextSkipped = [...skipped, current.id];
              setSkipped(nextSkipped);
              const next = startQueue(excuses, nextSkipped);
              setStatusLine(next ? `Skipped. Now reviewing ${next.student.studentId}.` : "");
            },
            onNext: () => {
              const next = startQueue(excuses, skipped);
              setStatusLine(next ? `Now reviewing ${next.student.studentId}.` : "");
            },
          }}
          onClose={() => {
            // The opener disappears when the decision no longer matches the filter.
            if (!queue && !pageRows.some((row) => row.id === current.id))
              requestAnimationFrame(() => reviewNextRef.current?.focus());
            setOpenId(undefined);
            setQueue(false);
            setStatusLine("");
          }}
          onDeleted={() => {
            setOpenId(undefined);
            setQueue(false);
            setStatusLine("");
            onRemove(current.id);
          }}
          onReload={async (id) => {
            const { response, body: result } = await attendanceJson(
              `/api/admin/event-attendance/excuses?code=${encodeURIComponent(event.code)}&id=${id}`,
              { cache: "no-store" },
            );
            const fresh = readOfficerExcuse(result?.excuse, current);
            if (!response.ok) throw new Error(result?.error ?? "Couldn't reload this excuse.");
            if (!fresh) throw new Error("Couldn't read the current excuse.");
            onChange(fresh);
            return fresh;
          }}
          onDecided={(updated, message) => {
            onChange(updated);
            if (!queue) {
              if (
                needsDecision(current.status) &&
                (updated.status === "Approved" || updated.status === "Appeal approved")
              ) {
                setStatusLine(approvalMessage(event, records, updated));
              } else setStatusLine(message);
              return;
            }
            const made = decided + 1;
            setDecided(made);
            const list = excuses.map((e) => (e.id === updated.id ? updated : e));
            const next = queueCandidates(list, skipped)[0];
            if (next) {
              setOpenId(next.id);
              setStatusLine(
                `${message.split(".")[0]} ${updated.student.studentId}; now reviewing ${next.student.studentId}.`,
              );
            } else {
              setOpenId(undefined);
              setQueueEnd(true);
              setStatusLine("");
            }
          }}
        />
      )}
    </div>
  );
}
