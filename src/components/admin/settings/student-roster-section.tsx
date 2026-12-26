"use client";

import { useMemo, useRef, useState } from "react";
import "../../../../styles/admin-clearance-setup.css";
import { Button, ButtonLink } from "@/components/admin/ui/buttons";
import { PageTitle } from "@/components/admin/ui/page-title";

import "../../../../styles/admin-page-roster.css";
import { useUnsavedChangesGuard } from "../ui/guarded-link";
import type { createOperatorClient } from "../clearance/operator-client";
import { Note } from "./roster/parts";
import { Directory } from "./roster/directory";
import { ImportFile } from "./roster/import-file";
import { Review, check } from "./roster/review";
import { combine, merge, savedRows, settleIds } from "./roster/grid-state";
import { Confirmation } from "./roster/confirmation";
import { compareDraft, ResolveConflicts } from "./roster/compare-draft";
import { useRosterSave } from "./roster/use-roster-save";
import { makeRow, record, travel, issues, type Row, type History } from "./roster/draft";
export {
  readRosterSetupRecovery,
  writeRosterSetupRecovery,
  migrateLegacyClearanceRosterRecovery,
  rosterRecoveryResolved,
  type RosterSetupRecovery,
} from "./roster/recovery";
/** Manages verified term student IDs and memberships with Excel/CSV import and durable recovery. */
export function StudentRosterSection({
  connected = true,
  operatorAuthorized = true,
  canManageAccounts = false,
  endpoint = "/api/admin/settings/roster",
  client,
  readOnly = false,
}: {
  connected?: boolean;
  operatorAuthorized?: boolean;
  canManageAccounts?: boolean;
  endpoint?: string;
  client?: ReturnType<typeof createOperatorClient>;
  readOnly?: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  return (
    <>
      <PageTitle title="Student roster" />
      <StudentRosterSectionInner
        key={`${connected}:${operatorAuthorized}:${endpoint}:${attempt}`}
        retry={() => setAttempt((previous) => previous + 1)}
        connected={connected}
        operatorAuthorized={operatorAuthorized}
        canManageAccounts={canManageAccounts}
        endpoint={endpoint}
        client={client}
        readOnly={readOnly}
      />
    </>
  );
}

function StudentRosterSectionInner({
  connected,
  operatorAuthorized,
  canManageAccounts,
  endpoint,
  client,
  readOnly,
  retry,
}: {
  connected: boolean;
  operatorAuthorized: boolean;
  canManageAccounts: boolean;
  endpoint: string;
  client?: ReturnType<typeof createOperatorClient>;
  readOnly: boolean;
  retry: () => void;
}) {
  const nextRowId = useRef(0);
  const createRow = (init?: Partial<Omit<Row, "id">>) =>
    makeRow("row-" + ++nextRowId.current, init);
  const [history, setHistory] = useState<History>({ past: [], future: [], rows: [] });
  const [pendingFile, setPendingFile] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [comparison, setComparison] = useState<ReturnType<typeof compareDraft>>(null);
  const [importing, setImporting] = useState(false);
  const [version, setVersion] = useState(0);
  const rows = history.rows;
  function resetReview() {
    setReviewing(false);
    setHistory((previous) => ({
      ...previous,
      rows: previous.rows.map((row) => ({
        ...row,
        sameStudent: false,
        exclude: false,
        correction: "",
        reason: "",
      })),
    }));
  }
  function resetDraft() {
    setReviewing(false);
    setEditing(false);
    setVersion((previous) => previous + 1);
    // Undo may recover exclusions, never a change already applied by the server.
    const excluded = rows
      .filter((row) => row.exclude)
      .map((row) => ({
        ...row,
        exclude: false,
        reason: "",
        evidence: row.evidence || save.sourceNote,
      }));
    setHistory({ past: excluded.length ? [excluded] : [], future: [], rows: [] });
    return excluded.length;
  }
  const save = useRosterSave({
    connected,
    operatorAuthorized,
    endpoint,
    client,
    resetReview,
    resetDraft,
    hideReview: () => setReviewing(false),
    recoverRows: (retained, roster) => {
      const existing = new Map(savedRows(roster).map((row) => [row.studentId, row]));
      const next = retained.map(({ studentId, name, profile }) => ({
        ...(existing.get(studentId) ?? createRow({ studentId, name })),
        ...profile,
      }));
      setHistory((previous) => record(previous, next));
    },
    rowCount: rows.length,
  });
  const { boot, roster, busy, error, message, storageReady, uncertain, reload, verifyHeadingRef } =
    save;
  const saved = useMemo(() => (boot ? savedRows(boot.roster) : []), [boot]);
  const savedIds = useMemo(() => new Set(saved.map((row) => row.studentId)), [saved]);
  const problems = useMemo(() => issues(rows, savedIds), [rows, savedIds]);
  const stale = rows.some((row) => row.original && row.revision !== boot?.roster.revision);
  const locked = readOnly || !storageReady || !!roster || uncertain || save.refreshRequired;
  const extended = !!boot?.roster.profiles;
  useUnsavedChangesGuard(!!boot && (editing || pendingFile || parsingFile || !!rows.length));
  function commit(next: Row[]) {
    setHistory((previous) => record(previous, next));
    save.setLoadedBatch(null);
    save.setAppliedReceipt(null);
    save.setMessage("");
    save.setError("");
  }
  function apply(updates: Row[]) {
    if (locked || busy || parsingFile || reviewing) return false;
    try {
      commit(merge(rows, settleIds(updates, combine(saved, rows))));
      return true;
    } catch (error) {
      save.setError((error as Error).message);
      return false;
    }
  }
  function undo(redo: boolean) {
    if (locked || busy || reviewing || parsingFile) return;
    if (!(redo ? history.future : history.past).length) return;
    setHistory((previous) => travel(previous, redo));
    save.setAppliedReceipt(null);
    save.setLoadedBatch(null);
    save.setError("");
    save.setMessage("");
  }
  function rebase() {
    const next = compareDraft(rows, saved);
    if (!next) {
      save.setError("A student left the roster. Discard the affected change first.");
      return;
    }
    if (next.conflicts.length) setComparison(next);
    else finishComparison(next.rows);
  }
  function finishComparison(next: Row[]) {
    setComparison(null);
    commit(merge([], next));
    save.setMessage("Compared with the latest list. You can undo this step.");
    save.pendingVerifyFocusRef.current = true;
  }
  function review() {
    save.setPreview(null);
    save.setAppliedReceipt(null);
    setReviewing(true);
    void check(save, rows);
  }
  function close() {
    setReviewing(false);
    save.setPreview(null);
    save.setPreviewDirty(false);
  }
  const available = connected && operatorAuthorized;
  const statusText = message || (!boot && !error ? "Loading roster…" : "");
  if (!available)
    return (
      <section
        className="clearance-operator-setup admin-settings-roster admin-settings-roster--disconnected"
        aria-label="Student roster"
      >
        <h2>Student roster</h2>
        <p role="status">
          {connected
            ? "This account does not have access to manage the student roster for this term."
            : "Student roster management is not connected yet for this term. Ask your SSC system administrator to enable it."}
        </p>
        {!connected && canManageAccounts && (
          <nav aria-label="Roster navigation" className="clearance-operator-setup__nav">
            <ButtonLink variant="secondary" href="/admin/settings?tab=accounts">
              Officer accounts
            </ButtonLink>
          </nav>
        )}
      </section>
    );

  return (
    <section
      className="admin-settings-roster rg-page"
      aria-label="Student roster"
      aria-busy={busy}
      data-revision={boot?.roster.revision}
    >
      <h2 className="rg-hidden">Student roster</h2>
      {error && (
        <Note
          tone="danger"
          action={
            !boot ? (
              <Button onClick={retry}>Try again</Button>
            ) : (
              save.refreshRequired && (
                <Button disabled={busy} onClick={() => void reload()}>
                  Retry refresh
                </Button>
              )
            )
          }
        >
          {error}
        </Note>
      )}
      {/* Unlocked messages appear beside the table. The unfinished save explains itself. */}
      <p
        role="status"
        aria-live="polite"
        className={locked && boot && !roster && statusText ? "rg-note" : "rg-hidden"}
      >
        {!boot || locked ? statusText : ""}
      </p>
      {!boot && (
        <div className="adm-surface rg-card rg-skeleton" aria-hidden={!error}>
          {error ? (
            <p>No student records loaded.</p>
          ) : (
            Array.from({ length: 10 }, (_, index) => <span key={index} />)
          )}
        </div>
      )}
      {boot && (
        <>
          {uncertain && storageReady && !roster && (
            <Note tone="danger">
              We don’t know whether your changes were saved. Check the result before trying again.
            </Note>
          )}
          {!readOnly && <Confirmation save={save} />}
          {stale && !locked && (
            <Note
              tone="danger"
              action={
                <Button disabled={busy || parsingFile} onClick={rebase}>
                  Compare with latest list
                </Button>
              }
            >
              The list changed while you were editing. Compare your changes with the latest names
              and details before saving.
            </Note>
          )}
          {comparison && !locked && (
            <ResolveConflicts
              comparison={comparison}
              cancel={() => setComparison(null)}
              finish={finishComparison}
            />
          )}
          <h3 className="rg-hidden" ref={verifyHeadingRef} tabIndex={-1}>
            Student list
          </h3>
          <fieldset className="rg-work" disabled={(busy && !reviewing) || parsingFile}>
            <legend className="rg-hidden">Student rows</legend>
            <Directory
              key={version}
              {...{
                saved,
                changes: rows,
                extended,
                locked,
                uncertain,
                refreshRequired: save.refreshRequired,
                apply,
                createRow,
                undo,
                dirty: setEditing,
                problems,
              }}
              message={locked || save.appliedReceipt ? "" : statusText}
              term={boot.termLabel}
              history={{ undo: !!history.past.length, redo: !!history.future.length }}
              onImport={() => setImporting(true)}
              onRefresh={() => void reload()}
              discard={(ids) => commit(rows.filter((row) => !ids.has(row.id)))}
              review={
                !locked &&
                rows.length > 0 && (
                  <Button
                    variant="primary"
                    disabled={busy || stale || parsingFile}
                    onClick={review}
                  >
                    Review and save ({rows.length.toLocaleString()})
                  </Button>
                )
              }
            />
            {save.loadedBatch && (
              <p className="rg-batch" aria-live="polite" aria-atomic="true">
                Loaded batch: {save.loadedBatch}
              </p>
            )}
          </fieldset>
          {!readOnly && (
            <ImportFile
              saved={saved}
              rows={rows}
              createRow={createRow}
              parsingFile={parsingFile}
              setParsingFile={setParsingFile}
              setPending={setPendingFile}
              open={importing && !locked}
              onClose={() => setImporting(false)}
              extended={extended}
              onLoad={(next, notice, file) => {
                if (file) save.setSourceNote(file.batch ? file.name : "");
                commit(next);
                setVersion((previous) => previous + 1);
                save.setLoadedBatch(file?.batch ?? null);
                save.setMessage(notice);
              }}
            />
          )}
          {reviewing && !locked && (
            <Review
              {...{ save, rows, close }}
              update={(next) => setHistory((previous) => ({ ...previous, rows: next }))}
            />
          )}
        </>
      )}
      <nav aria-label="Roster navigation" className="rg-links">
        <ButtonLink variant="ghost" href="/admin/clearance/setup">
          Open clearance setup
        </ButtonLink>
      </nav>
    </section>
  );
}
