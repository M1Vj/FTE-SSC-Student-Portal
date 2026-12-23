"use client";
import { useEffect, useRef, useState } from "react";
import {
  parseRoster,
  rosterProblemText,
  ROSTER_MAX_BYTES,
  ROSTER_MAX_STUDENTS,
  type RosterCheck,
} from "@/domain/payments-up1";
import { Button, Dialog, FileField, ScrollTable, TextareaField } from "@/components/admin/ui";
import { RosterCsvFallback } from "../shared/roster-csv-fallback";
import { SettingsRosterChoice } from "../shared/settings-roster-choice";
import type { CurrentRosterStudent, SettingsRoster } from "@/domain/settings-roster-reuse";
import {
  loadSettingsRoster,
  loadSettingsRosterSummary,
} from "@/server/admin/actions/payment-settings-roster";

const SHOWN_PROBLEMS = 20;
const count = (n: number) => n.toLocaleString("en-US");
const students = (n: number) => `${count(n)} student${n === 1 ? "" : "s"}`;

export function RosterImport({
  open,
  onOpenChange,
  current,
  onImport,
  onImportSettings,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: readonly CurrentRosterStudent[];
  onImport: (text: string, count: number) => Promise<string | null>;
  onImportSettings: (roster: SettingsRoster) => Promise<string | null>;
}) {
  const [text, setText] = useState(""),
    [textError, setTextError] = useState(""),
    [fileError, setFileError] = useState(""),
    [preview, setPreview] = useState<RosterCheck | null>(null),
    [busy, setBusy] = useState(false),
    [saveError, setSaveError] = useState(""),
    [csvOpen, setCsvOpen] = useState(false);
  const summary = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (preview) summary.current?.focus();
  }, [preview]);
  function check() {
    setSaveError("");
    if (!text.trim()) {
      setTextError("Paste the list or choose a CSV file first.");
      return;
    }
    const result = parseRoster(text);
    setPreview(
      result.total === 0 && result.problems.length === 0
        ? {
            ...result,
            problems: [{ row: 0, message: "No students found. Add one student per line." }],
          }
        : result,
    );
  }
  function back() {
    setPreview(null);
    setSaveError("");
    requestAnimationFrame(() => document.getElementById("pay-roster-text")?.focus());
  }
  async function confirm() {
    if (!preview || busy || preview.problems.length) return;
    setBusy(true);
    setSaveError("");
    const error = await onImport(text, preview.students.length);
    setBusy(false);
    if (error) setSaveError(error);
  }
  const currentCount = current.length;
  const replacing = currentCount > 0;
  const listProblems = preview?.problems.filter((p) => p.row === 0) ?? [];
  const rowProblems = preview?.problems.filter((p) => p.row > 0) ?? [];
  const blocked = !!preview?.problems.length;
  const importCount = preview?.students.length ?? 0;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title="Import expected payers"
      size="lg"
      footer={
        preview ? (
          <>
            <Button disabled={busy} onClick={back}>
              Back
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={blocked}
              onClick={() => void confirm()}
            >
              {replacing
                ? `Replace roster with ${students(importCount)}`
                : `Import ${students(importCount)}`}
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        )
      }
    >
      {preview ? (
        <div className="pay-admin-stack">
          <p role="status" tabIndex={-1} ref={summary}>
            {`Found ${students(preview.total)}.`}{" "}
            {rowProblems.length === 0
              ? listProblems.length
                ? ""
                : "No rows need fixing."
              : `${count(rowProblems.length)} ${rowProblems.length === 1 ? "row needs" : "rows need"} fixing.`}
          </p>
          {listProblems.map((p) => (
            <p key={p.message} role="alert" className="pay-error">
              {p.message}
            </p>
          ))}
          {rowProblems.length > 0 && (
            <ul className="pay-admin-problems" aria-label="Rows that need fixing">
              {rowProblems.slice(0, SHOWN_PROBLEMS).map((p) => (
                <li key={p.row}>{rosterProblemText(p)}</li>
              ))}
              {rowProblems.length > SHOWN_PROBLEMS && (
                <li>and {count(rowProblems.length - SHOWN_PROBLEMS)} more</li>
              )}
            </ul>
          )}
          {preview.students.length > 0 && (
            <ScrollTable
              caption="First rows of the roster"
              scrollMode="dialog"
              rows={preview.students.slice(0, 5)}
              rowKey={(r) => r.studentId}
              rowLabel={(r) => r.studentId}
              columns={[
                { key: "id", header: "ID", render: (r) => r.studentId },
                { key: "name", header: "Name", render: (r) => r.name },
                { key: "program", header: "Program", render: (r) => r.program },
                { key: "year", header: "Year", render: (r) => r.year },
              ]}
              mobile={{
                primary: (r) => r.name,
                meta: (r) => [r.studentId, r.program, r.year].filter(Boolean).join(" · "),
              }}
              emptyState={null}
            />
          )}
          {blocked ? (
            <p>Fix the rows above, then check again.</p>
          ) : (
            replacing && (
              <p className="pay-review-warning">
                This replaces the current roster of {students(currentCount)}. Payments already made
                are kept.
              </p>
            )
          )}
          {saveError && (
            <p role="alert" className="pay-error">
              {saveError}
            </p>
          )}
        </div>
      ) : (
        <div className="pay-admin-stack">
          <SettingsRosterChoice
            current={current}
            loadSummary={loadSettingsRosterSummary}
            loadRoster={loadSettingsRoster}
            onApply={async (roster) => {
              setBusy(true);
              try {
                return await onImportSettings(roster);
              } finally {
                setBusy(false);
              }
            }}
          />
          <RosterCsvFallback
            filename="expected-payer-roster-template.csv"
            instructions={`Start with the header below. All four columns are required. Paste from Excel or Google Sheets, or upload a CSV file. Up to ${count(ROSTER_MAX_STUDENTS)} students.`}
            open={csvOpen}
            onOpenChange={setCsvOpen}
          >
            <TextareaField
              id="pay-roster-text"
              label="Paste the list"
              rows={8}
              spellCheck={false}
              value={text}
              error={textError}
              onChange={(e) => {
                setText(e.target.value);
                setTextError("");
              }}
            />
            <FileField
              label="Or upload a CSV file"
              accept=".csv,text/csv"
              maxBytes={ROSTER_MAX_BYTES}
              error={fileError}
              onChangeCapture={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file && !/\.csv$/i.test(file.name)) {
                  // Keep the roster's plain-language error instead of the kit's MIME-type message.
                  event.stopPropagation();
                  event.currentTarget.value = "";
                  setFileError("Choose a .csv file.");
                }
              }}
              onFilesChange={async (files) => {
                const file = files[0];
                if (!file) return;
                if (!/\.csv$/i.test(file.name)) {
                  setFileError("Choose a .csv file.");
                  return;
                }
                if (file.size > ROSTER_MAX_BYTES) {
                  setFileError("This file is too big. The limit is 1 MB.");
                  return;
                }
                setText(await file.text());
                setFileError("");
                setTextError("");
              }}
            />
            <div>
              <Button disabled={busy} variant="primary" onClick={check}>
                Check list
              </Button>
            </div>
          </RosterCsvFallback>
        </div>
      )}
    </Dialog>
  );
}
