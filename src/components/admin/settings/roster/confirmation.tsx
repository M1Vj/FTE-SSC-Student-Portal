import { useMemo } from "react";
import type { useRosterSave } from "./use-roster-save";
import { Button } from "../../ui/buttons";
import { StatusChip } from "../../ui/core";
import { CheckboxField, TextField } from "../../ui/fields";
import { PaginationBar } from "../../ui/pagination-bar";
import { count, Icon } from "./parts";
const SAVED_LIST_PAGE_SIZE = 50;

const states: Record<string, { label: string; tone: "warning" | "info" | "danger"; help: string }> =
  {
    review: {
      label: "Ready to save",
      tone: "info",
      help: "These changes are checked but not saved yet.",
    },
    pending: {
      label: "Still saving",
      tone: "warning",
      help: "The server is still working on this. Check again before trying anything else.",
    },
    unconfirmed: {
      label: "Not confirmed",
      tone: "warning",
      help: "We don’t know yet whether your last changes were saved. Check before editing again.",
    },
    expired: {
      label: "Expired",
      tone: "danger",
      help: "This took too long and nothing was saved. Dismiss it to continue.",
    },
    unknown: {
      label: "Not saved",
      tone: "danger",
      help: "These changes never reached the server. Dismiss this to continue.",
    },
  };

export function Confirmation({ save }: { save: ReturnType<typeof useRosterSave> }) {
  const {
    boot,
    roster,
    busy,
    appliedReceipt,
    rosterHeadingRef,
    receiptHeadingRef,
    stagedSearch,
    setStagedSearch,
    stagedPage,
    setStagedPage,
    inspectOriginalRoster,
    dismissCurrentHandle,
    confirmRoster,
    confirmRosterImport,
    setConfirmRoster,
    uncertain,
    storageReady,
    startAgain,
  } = save;
  const filteredStagedRows = useMemo(() => {
    const all = roster?.rows ?? [];
    const q = stagedSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (s) =>
        s.studentId.toLowerCase().includes(q) ||
        (s.profile?.name ?? s.name).toLowerCase().includes(q),
    );
  }, [roster?.rows, stagedSearch]);

  const totalStagedPages = Math.max(1, Math.ceil(filteredStagedRows.length / SAVED_LIST_PAGE_SIZE));
  const safeStagedPage = Math.min(stagedPage, totalStagedPages);
  const visibleStagedRows =
    (roster?.rows?.length ?? 0) > SAVED_LIST_PAGE_SIZE
      ? filteredStagedRows.slice(
          (safeStagedPage - 1) * SAVED_LIST_PAGE_SIZE,
          safeStagedPage * SAVED_LIST_PAGE_SIZE,
        )
      : filteredStagedRows;

  if (!boot) return null;
  const review = roster?.status === "review";
  const canConfirm =
    review && roster?.confirmationAllowed && !!roster.digest && !!roster.rows?.length;
  const state =
    roster &&
    (review && (uncertain || !canConfirm)
      ? states.unconfirmed
      : (states[roster.status] ?? states.unconfirmed));
  const closed = roster?.status === "expired" || roster?.status === "unknown";
  const added = appliedReceipt?.receipt?.insertedMemberships ?? 0;
  return (
    <>
      {roster && state && (
        <section className="adm-surface rg-panel" aria-label="Unfinished save">
          <header>
            <h3 ref={rosterHeadingRef} tabIndex={-1}>
              Unfinished save
            </h3>
            <StatusChip tone={state.tone}>{state.label}</StatusChip>
          </header>
          <p>
            {state.help}
            {!!roster.newMemberships && ` They add ${count(roster.newMemberships, "student")}.`}
          </p>
          {roster.rows?.some((r) => r.profile) && (
            <p>
              Name and archive changes apply to this list and to new attendance and payment lists.
              Clearance and existing lists stay unchanged.
            </p>
          )}
          {roster.rows && (
            <>
              {roster.rows.length > SAVED_LIST_PAGE_SIZE && (
                <TextField
                  label="Search these students"
                  type="search"
                  placeholder="Find a name or ID"
                  value={stagedSearch}
                  onChange={(e) => {
                    setStagedSearch(e.target.value);
                    setStagedPage(1);
                  }}
                />
              )}
              <ul className="rg-staged" tabIndex={0} aria-label="Students in this save">
                {!visibleStagedRows.length && stagedSearch && (
                  <li role="status">No students match. Clear the search to show everyone.</li>
                )}
                {visibleStagedRows.map((r) => (
                  <li key={r.sourceRow}>
                    Row {r.sourceRow}: {r.profile?.name ?? r.name} · {r.studentId}
                    {r.profile && (
                      <span>
                        {" "}
                        · {r.profile.program || "No program"} · {r.profile.year || "No year"} ·{" "}
                        {r.profile.archived ? "Archived" : "Active"}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {roster.rows.length > SAVED_LIST_PAGE_SIZE && (
                <PaginationBar
                  page={safeStagedPage}
                  pageCount={totalStagedPages}
                  total={filteredStagedRows.length}
                  pageSize={SAVED_LIST_PAGE_SIZE}
                  onPageChange={setStagedPage}
                />
              )}
            </>
          )}
          {save.separateDraft && review && (
            <p>
              You have a separate draft in this tab. It will stay here while you check this save.
              Only save these students if you recognize the list. Otherwise, check again after the
              review expires.
            </p>
          )}
          {canConfirm && (
            <CheckboxField
              label="I checked these students and want to save them"
              disabled={busy || uncertain || !storageReady}
              checked={confirmRoster}
              onChange={(e) => setConfirmRoster(e.target.checked)}
            />
          )}
          <div className="rg-actions">
            {canConfirm && (
              <Button
                variant="primary"
                disabled={busy || uncertain || !storageReady || !confirmRoster}
                onClick={() => void confirmRosterImport()}
              >
                Save these changes
              </Button>
            )}
            {canConfirm && !uncertain && !save.separateDraft && (
              <Button disabled={busy || !storageReady} onClick={() => void save.editAgain()}>
                Go back to editing
              </Button>
            )}
            {roster.status === "expired" && (
              <Button
                variant="primary"
                disabled={busy || !storageReady}
                onClick={() => dismissCurrentHandle("Expired save dismissed. You can edit again.")}
              >
                Dismiss expired save
              </Button>
            )}
            {roster.status === "unknown" && (
              <Button
                variant="primary"
                disabled={busy || !storageReady}
                onClick={() =>
                  dismissCurrentHandle("Unfinished save dismissed. You can edit again.")
                }
              >
                Dismiss unfinished save
              </Button>
            )}
            <Button
              variant={review || closed ? "secondary" : "primary"}
              disabled={busy}
              onClick={() => void inspectOriginalRoster()}
            >
              Check save result
            </Button>
          </div>
        </section>
      )}
      {appliedReceipt && (
        <section
          className="adm-surface rg-panel rg-panel--done"
          aria-label="Saved changes"
          data-revision={appliedReceipt.receipt?.revision ?? boot.roster.revision}
        >
          <header>
            <Icon name="check" />
            <h3 ref={receiptHeadingRef} tabIndex={-1}>
              Changes saved
            </h3>
            {added > 0 && <p>{count(added, "student")} added</p>}
            {!!appliedReceipt.excludedCount && (
              <p>
                {count(appliedReceipt.excludedCount, "row")} excluded. Use Undo to return them to
                your draft before leaving this page.
              </p>
            )}
            {appliedReceipt.fileBatch && <p>From file: {appliedReceipt.fileBatch}</p>}
            <Button disabled={busy} onClick={startAgain}>
              Done
            </Button>
          </header>
        </section>
      )}
    </>
  );
}
