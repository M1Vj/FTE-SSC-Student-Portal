"use client";
import { useMemo, useRef, useState, type FormEvent } from "react";
import type { AttendanceEvent, StudentIdentity } from "@/domain/event-attendance";
import {
  excuseDeadline,
  POLICY_AUTHORITY_REQUIRED,
  POLICY_ZERO_REQUIRED,
  requiredRoster,
  type RequiredAttendees,
} from "@/domain/event-excuses";
import {
  Button,
  Card,
  CheckboxField,
  Dialog,
  ErrorSummary,
  FieldGroup,
  FormGrid,
  MoneyField,
  NumberField,
  PaginationBar,
  RadioGroupField,
  ScrollTable,
  SwitchField,
  TextareaField,
  TextField,
  useAnnounce,
} from "../ui";
import { formatManila, fromManilaInput, toManilaInput } from "@/components/event-attendance/format";

const GROUPS = [
  { field: "program", label: "Program", noun: "program" },
  { field: "year", label: "Year level", noun: "year level" },
] as const;
type GroupField = (typeof GROUPS)[number]["field"];
type Filter = Record<GroupField, string[]>;
type GroupValue = { label: string; count: number };
const PAGE = 50;
/** Fine and maximum errors live inside the fines group; link the summary there. */
const SUMMARY_TARGET: Record<string, string> = { fine: "fines", cap: "fines" };

const norm = (v: string) => v.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const savedValues = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Array.isArray(value) ? value.map(String) : [];

/** The search narrows what is shown only; selections hidden by it stay selected. */
export function visibleGroupValues(values: readonly GroupValue[], query: string) {
  const q = norm(query);
  return q ? values.filter((v) => norm(v.label).includes(q)) : [...values];
}

export function groupValueCounts(roster: readonly StudentIdentity[], field: GroupField) {
  const counts = new Map<string, { label: string; count: number }>();
  for (const s of roster) {
    const value = s[field]?.trim();
    if (!value) continue;
    const key = norm(value);
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { label: value, count: 1 });
  }
  return [...counts.values()].sort((a, b) =>
    a.label.localeCompare(b.label, "en", { numeric: true }),
  );
}

function GroupChecklist({
  group,
  values,
  selected,
  onToggle,
}: {
  group: (typeof GROUPS)[number];
  values: GroupValue[];
  selected: string[];
  onToggle: (value: string, checked: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const known = new Set(values.map((v) => norm(v.label)));
  const stale = selected.filter((v) => !known.has(norm(v)));
  const isChecked = (label: string) => selected.some((v) => norm(v) === norm(label));
  const shown = visibleGroupValues(values, query);
  return (
    <fieldset className="ea-policy-group">
      <legend>{group.label}</legend>
      {values.length > 12 && (
        <TextField
          label={`Find a ${group.noun}`}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <p className="ea-hint" aria-live="polite">
        {selected.length ? `${selected.length} selected` : "Any"}
      </p>
      <div className="ea-policy-checks">
        {stale.map((v) => (
          <CheckboxField
            key={`stale-${v}`}
            className="ea-policy-check"
            label={`${v} (not in roster)`}
            checked
            onChange={(e) => onToggle(v, e.target.checked)}
          />
        ))}
        {shown.map((v) => (
          <CheckboxField
            key={v.label}
            className="ea-policy-check"
            label={`${v.label} (${v.count})`}
            checked={isChecked(v.label)}
            onChange={(e) => onToggle(v.label, e.target.checked)}
          />
        ))}
        {!shown.length && <p className="ea-hint">No {group.noun} matches.</p>}
      </div>
    </fieldset>
  );
}

export function PolicySettings({
  event,
  onSaved,
  onSave,
}: {
  event: AttendanceEvent;
  onSaved: (event: AttendanceEvent) => void;
  onSave: (event: AttendanceEvent) => Promise<AttendanceEvent>;
}) {
  const announce = useAnnounce();
  const roster = event.roster;
  const hasRoster = roster.length > 0;
  const saved = event.requiredAttendees;
  const [mode, setMode] = useState<"all" | "filter">(saved?.mode ?? "all");
  const [filter, setFilter] = useState<Filter>({
    program: savedValues(saved?.program),
    year: savedValues(saved?.year),
  });
  const [authority, setAuthority] = useState(event.authorityReference ?? "");
  const [deadline, setDeadline] = useState(toManilaInput(excuseDeadline(event)));
  const [retention, setRetention] = useState(String(event.attachmentRetentionDays ?? 30));
  const [finesOn, setFinesOn] = useState((event.finePerAbsenceCentavos ?? 0) > 0);
  const [fine, setFine] = useState<number | null>(
    (event.finePerAbsenceCentavos ?? 0) > 0 ? event.finePerAbsenceCentavos! : null,
  );
  const [cap, setCap] = useState<number | null>(event.fineCapCentavos ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewPage, setPreviewPage] = useState(1);
  const groupRef = useRef<HTMLDivElement>(null);
  const authorityRef = useRef<HTMLDivElement>(null);
  const fineRef = useRef<HTMLDivElement>(null);
  const deadlineRef = useRef<HTMLDivElement>(null);

  const rule: RequiredAttendees =
    mode === "all"
      ? { mode }
      : {
          mode,
          ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v.length)),
        };
  const required = useMemo(
    () => requiredRoster({ ...event, requiredAttendees: rule }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [event, mode, filter],
  );
  const choices = GROUPS.map((g) => {
    const values = groupValueCounts(roster, g.field);
    const known = new Set(values.map((v) => norm(v.label)));
    const stale = filter[g.field].some((v) => !known.has(norm(v)));
    return { ...g, values, stale };
  });
  const visibleGroups = choices.filter((g) => g.values.length || g.stale);
  const hasStale = mode === "filter" && choices.some((g) => g.stale);
  const filterEmpty = mode === "filter" && !Object.values(filter).some((v) => v.length);
  const toggle = (field: GroupField, value: string, checked: boolean) =>
    setFilter((f) => ({
      ...f,
      [field]: checked
        ? [...f[field].filter((v) => norm(v) !== norm(value)), value]
        : f[field].filter((v) => norm(v) !== norm(value)),
    }));
  const defaultDeadline = toManilaInput(excuseDeadline({ ...event, excuseDeadline: undefined }));
  const link = `/attend/${event.code}/excuse`;

  function validate() {
    const next: Record<string, string> = {};
    if (hasRoster && mode === "filter" && (filterEmpty || required.length === 0))
      next.required = filterEmpty
        ? "Choose at least one program or year level, or pick Everyone on the roster."
        : POLICY_ZERO_REQUIRED;
    if (!fromManilaInput(deadline)) next.deadline = "Choose the excuse deadline.";
    const days = Number(retention);
    if (!Number.isInteger(days) || days < 1 || days > 3650)
      next.retention = "Enter a whole number of days from 1 to 3650.";
    if (finesOn) {
      if (!fine || fine < 100) next.fine = "Enter a fine of at least ₱1.00.";
      if (cap !== null && fine && cap < fine)
        next.cap = "The maximum can't be lower than the fine for one session.";
      if (!authority.trim()) next.authority = POLICY_AUTHORITY_REQUIRED;
      if (!hasRoster || required.length === 0) next.fines = "Fines need students who must attend.";
    }
    return next;
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length) {
      const target = next.required
        ? (groupRef.current?.querySelector<HTMLElement>(".ea-policy-groups") ?? groupRef.current)
        : next.authority
          ? authorityRef.current
          : next.fine || next.cap || next.fines
            ? fineRef.current
            : deadlineRef.current;
      requestAnimationFrame(() =>
        target?.querySelector<HTMLElement>("input:not([disabled]), select, textarea")?.focus(),
      );
      return;
    }
    setBusy(true);
    try {
      const result = await onSave({
        ...event,
        requiredAttendees: hasRoster ? rule : { mode: "all" },
        authorityReference: authority.trim(),
        excuseDeadline: fromManilaInput(deadline),
        attachmentRetentionDays: Number(retention),
        finePerAbsenceCentavos: finesOn ? (fine ?? 0) : 0,
        fineCapCentavos: finesOn ? cap : null,
      });
      onSaved(result);
      announce("Attendance rules saved.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Couldn't save. Try again.";
      // The server repeats the cross-field rules; show them on the field they belong to.
      const field =
        message === POLICY_AUTHORITY_REQUIRED
          ? "authority"
          : message === POLICY_ZERO_REQUIRED
            ? "required"
            : "form";
      setErrors({ [field]: message });
      if (field !== "form")
        requestAnimationFrame(() =>
          (field === "authority" ? authorityRef : groupRef).current
            ?.querySelector<HTMLElement>("input:not([disabled]), textarea")
            ?.focus(),
        );
    } finally {
      setBusy(false);
    }
  }

  const summary = Object.entries(errors)
    .filter(([k]) => k !== "form")
    .map(([k, message]) => ({ id: `policy-${SUMMARY_TARGET[k] ?? k}`, message }));
  const previewRows = required.slice((previewPage - 1) * PAGE, previewPage * PAGE);

  return (
    <Card title="Attendance rules">
      <form
        aria-label="Attendance rules"
        className="ea-policy"
        noValidate
        onSubmit={(e) => void save(e)}
      >
        {summary.length > 0 && <ErrorSummary errors={summary} />}
        {errors.form && (
          <p role="alert" className="ea-provisional">
            {errors.form}
          </p>
        )}
        <FieldGroup
          title="Who must attend"
          hint={
            hasRoster
              ? "Only students who must attend can be marked absent or fined."
              : "Import a roster in Edit event to choose who must attend. Without a roster, nobody counts as absent and no fines are computed."
          }
        >
          <div ref={groupRef} id="policy-required">
            <RadioGroupField
              name="requiredMode"
              label="Roster coverage"
              variant="cards"
              value={mode}
              disabled={!hasRoster}
              onChange={(e) => setMode(e.target.value as "all" | "filter")}
              hint="Leave a group empty to include everyone in it. Students must match every group you fill in."
              error={errors.required}
              options={[
                {
                  value: "all",
                  label: "Everyone on the roster",
                  description: hasRoster
                    ? `All ${roster.length} roster ${roster.length === 1 ? "student" : "students"}.`
                    : "No roster imported yet.",
                },
                {
                  value: "filter",
                  label: "Only part of the roster",
                  description: "Choose programs or year levels.",
                },
              ]}
            />
            {hasRoster && mode === "filter" && (
              <div className="ea-policy-groups">
                <FormGrid pairs>
                  {visibleGroups.map((g) => (
                    <GroupChecklist
                      key={g.field}
                      group={g}
                      values={g.values}
                      selected={filter[g.field]}
                      onToggle={(value, checked) => toggle(g.field, value, checked)}
                    />
                  ))}
                </FormGrid>
                {hasStale && (
                  <p className="ea-provisional" role="note">
                    Some saved choices aren&apos;t in the new roster. Untick them or re-import the
                    roster.
                  </p>
                )}
              </div>
            )}
          </div>
          {hasRoster && (
            <div className="ea-policy-count">
              <p role="status" aria-live="polite">
                {required.length} of {roster.length} roster students must attend.
              </p>
              <Button
                variant="secondary"
                type="button"
                disabled={!required.length}
                onClick={() => {
                  setPreviewPage(1);
                  setPreviewOpen(true);
                }}
              >
                Show who must attend
              </Button>
            </div>
          )}
          <div ref={authorityRef} id="policy-authority">
            <TextareaField
              label="Authority / policy reference"
              value={authority}
              maxLength={500}
              rows={3}
              onChange={(e) => setAuthority(e.target.value)}
              required={finesOn}
              error={errors.authority}
              hint="Who approves absences and sanctions, and the rule they follow. Example: SSC Resolution No. 12, s. 2026, approved by the SSC Executive Board."
            />
          </div>
        </FieldGroup>

        <FieldGroup title="Excuses">
          <div ref={deadlineRef} className="ea-policy-deadline" id="policy-deadline">
            <TextField
              label="Excuse deadline (Manila time)"
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              required
              error={errors.deadline}
              hint={`Students can submit excuses until this time. Default: 7 days after the last session (${formatManila(fromManilaInput(defaultDeadline))}).`}
            />
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => setDeadline(defaultDeadline)}
            >
              Use default
            </Button>
          </div>
          <div id="policy-retention">
            <NumberField
              label="Keep excuse files for (days)"
              min={1}
              max={3650}
              step={1}
              value={retention}
              onChange={(e) => setRetention(e.target.value)}
              required
              error={errors.retention}
              hint="Attached files are deleted this many days after the final decision. Decisions and history are kept."
            />
          </div>
          <div className="ea-policy-link">
            {event.status === "draft" ? (
              // Draft events have no student excuse form yet; explain how to publish instead.
              <p>
                Students can’t submit excuses for a draft. Go back to Event attendance and select
                this event. Choose Edit event, set Event status to Open and save.
              </p>
            ) : (
              <>
                <p>
                  Students submit at <code>{link}</code>
                </p>
                <Button
                  size="sm"
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(`${window.location.origin}${link}`);
                      announce("Excuse link copied.");
                    } catch {
                      announce("Could not copy the excuse link. Check clipboard permission.");
                    }
                  }}
                >
                  Copy excuse link
                </Button>
              </>
            )}
          </div>
        </FieldGroup>

        <FieldGroup title="Fines (optional)">
          <div ref={fineRef} id="policy-fines" tabIndex={-1}>
            <SwitchField
              id="ea-fines-switch"
              label="Compute fines for this event"
              checked={finesOn}
              onChange={(e) => setFinesOn(e.target.checked)}
              error={errors.fines}
            />
            {finesOn && (
              <FormGrid pairs>
                <MoneyField
                  label="Fine per missed session"
                  valueCents={fine}
                  onCentsChange={setFine}
                  minCents={100}
                  required
                  error={errors.fine}
                  hint="Charged for each required session a student missed without an approved excuse."
                />
                <MoneyField
                  label="Maximum per student (optional)"
                  valueCents={cap}
                  onCentsChange={setCap}
                  error={errors.cap}
                  hint="Leave blank for no maximum."
                />
              </FormGrid>
            )}
            <p className="ea-hint">This app only computes fines. It doesn&apos;t collect them.</p>
          </div>
        </FieldGroup>

        <div className="ea-admin-actions">
          <Button variant="primary" type="submit" loading={busy}>
            Save rules
          </Button>
        </div>
      </form>

      <Dialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        size="lg"
        title={`Students who must attend (${required.length})`}
      >
        <ScrollTable<StudentIdentity>
          caption="Students who must attend"
          scrollMode="dialog"
          columns={[
            { key: "id", header: "Student ID", width: "140px", render: (s) => s.studentId },
            { key: "name", header: "Name", render: (s) => s.name ?? "—" },
            { key: "program", header: "Program", width: "120px", render: (s) => s.program ?? "—" },
            { key: "year", header: "Year", width: "80px", render: (s) => s.year ?? "—" },
          ]}
          rows={previewRows}
          rowKey={(s) => s.studentId}
          rowLabel={(s) => `${s.name ?? s.studentId}`}
          mobile={{
            primary: (s) => s.name ?? s.studentId,
            meta: (s) => [s.studentId, s.program, s.year].filter(Boolean).join(" · "),
          }}
          emptyState={<p>No students match.</p>}
        />
        <PaginationBar
          page={previewPage}
          pageCount={Math.ceil(required.length / PAGE)}
          total={required.length}
          pageSize={PAGE}
          onPageChange={setPreviewPage}
        />
      </Dialog>
    </Card>
  );
}
