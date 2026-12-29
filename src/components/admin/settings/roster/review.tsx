import { useMemo, useState } from "react";
import { Button } from "../../ui/buttons";
import { Dialog } from "../../ui/dialogs";
import { CheckboxField, TextField } from "../../ui/fields";
import { useAdminIdentity } from "../../ui/admin-identity";
import { fields, labels, type Row, issues } from "./draft";
import { knownIds, marker, settleId } from "./grid-state";
import { Icon, rowIcons } from "./parts";
import {
  attest,
  cleanNote,
  matchesReview,
  reviewRequest,
  type Preview,
  type RosterView,
} from "./request";
import type { useRosterSave } from "./use-roster-save";

const PREVIEW_PROBLEM_LABELS: Record<string, string> = {
  missing_id: "Missing student ID",
  invalid_id: "Invalid student ID format",
  payment_id_incompatible: "Use only letters, numbers, or dashes (max 40 characters)",
  missing_name: "Missing student name",
  invalid_name: "Invalid student name",
  duplicate_import_id: "Duplicate student ID in this list",
  ambiguous_reference_id: "Matches multiple saved records",
  invalid_profile: "Check the name, program and year, or exclude this change",
  verified_name_conflict: "This ID was verified earlier under a different name. Check the ID.",
  same_student_unneeded: "This ID has no other verified name. Clear “Same student”.",
  name_conflict: "Name differs from the saved student record",
  unverified_directory_match: "Does not match a saved record",
};

type Save = ReturnType<typeof useRosterSave>;
export async function check(save: Save, rows: Row[], corrections = false) {
  if (!save.boot || save.lock.current) return;
  try {
    const preview = await save.call("preview_roster", {
      input: reviewRequest(save.boot, rows, save.sourceNote, corrections ? save.preview : null),
    });
    save.setPreview(preview as Preview);
    save.setPreviewDirty(
      !corrections && rows.some((row) => row.exclude || row.correction || row.sameStudent),
    );
  } catch {
    /* The request boundary keeps the draft and reports the error. */
  }
}
export function Review({
  save,
  rows,
  close,
  update,
}: {
  save: Save;
  rows: Row[];
  close: () => void;
  update: (rows: Row[]) => void;
}) {
  const { isSuperAdmin } = useAdminIdentity();
  const [confirmed, setConfirmed] = useState(false);
  const [page, setPage] = useState(0);
  const { boot, busy, preview, previewDirty, sourceNote, setSourceNote } = save;
  const reviewed = useMemo(
    () => new Map(preview?.reviewed?.map((row) => [row.row, row])),
    [preview],
  );
  const saved = useMemo(() => new Set(boot?.roster.identities.map((row) => row.studentId)), [boot]);
  // A typed correction is tidied like any other ID.
  const settled = useMemo(() => {
    const pending = knownIds(rows.filter((row) => !row.correction.trim()));
    const known = { has: (key: string) => saved.has(key) || pending.has(key) };
    return rows.map((row) =>
      row.correction.trim() ? { ...row, correction: settleId(row.correction.trim(), known) } : row,
    );
  }, [rows, saved]);
  const included = useMemo(() => settled.filter((row) => !row.exclude), [settled]);
  const problems = useMemo(
    () =>
      issues(
        included.map((row) =>
          row.correction.trim() &&
          row.correction.trim().toUpperCase() !== row.studentId.trim().toUpperCase()
            ? {
                ...row,
                duplicateSource: false,
                ambiguousReference: false,
                studentId: row.correction.trim(),
              }
            : row,
        ),
        saved,
      ),
    [included, saved],
  );
  if (!boot) return null;
  const pages = Math.ceil(rows.length / 50);
  const added = included.filter((row) => !row.original).length;
  const archived = included.filter((row) => marker(row) === "Archived").length;
  const restored = included.filter((row) => marker(row) === "Restored").length;
  const totals = [
    [added, "added"],
    [included.length - added - archived - restored, "edited"],
    [archived, "archived"],
    [restored, "restored"],
    [rows.length - included.length, "excluded"],
  ] as const;
  const full =
    saved.size +
      included.filter(
        (row) => !saved.has((row.correction.trim() || row.studentId.trim()).toUpperCase()),
      ).length >
    5000;
  const missingReason = rows.some(
    (row) => (row.correction.trim() || row.exclude || row.sameStudent) && !row.reason.trim(),
  );
  const flagged = rows.flatMap((row, index) =>
    !row.exclude && (reviewed.get(index + 1)?.status === "needs_review" || problems.has(row.id))
      ? [index]
      : [],
  );
  const unresolved = flagged.length > 0;
  const ready =
    !!preview &&
    !previewDirty &&
    !missingReason &&
    !full &&
    preview.candidateCount > 0 &&
    !preview.unresolvedCount &&
    !unresolved;
  function change(row: Row, patch: Partial<Row>) {
    setConfirmed(false);
    save.setPreviewDirty(true);
    update(rows.map((item) => (item === row ? { ...item, ...patch } : item)));
  }
  async function submit() {
    if (
      !boot ||
      !ready ||
      !confirmed ||
      !cleanNote(sourceNote) ||
      save.lock.current ||
      !save.storageReady ||
      save.uncertain
    )
      return;
    const handle = crypto.randomUUID();
    try {
      const result = (await save.call(
        "stage_roster",
        {
          handle,
          input: reviewRequest(boot, rows, sourceNote, preview),
          attestations: attest(rows, sourceNote),
        },
        true,
      )) as RosterView;
      const staged = { ...result, handle };
      const exact = result.handle === handle && matchesReview(staged, rows);
      if (!exact) save.disownDraft();
      save.setRoster(exact ? staged : { handle, status: "unconfirmed" });
      save.setStagedSearch("");
      save.setStagedPage(1);
      close();
      if (exact) await save.confirmRosterImport(staged);
      else
        save.setMessage(
          "Check the original operation before confirming. The server returned a different result.",
        );
    } catch {
      setConfirmed(false);
    }
  }
  return (
    <Dialog
      open
      title="Review and save"
      size="lg"
      onOpenChange={() => {
        if (!busy) close();
      }}
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            Back to roster
          </Button>
          {!preview || previewDirty ? (
            <Button
              variant="primary"
              disabled={busy || missingReason || !included.length}
              onClick={() => {
                update(settled);
                void check(save, settled, !!preview);
              }}
            >
              {busy ? "Checking…" : "Check corrections"}
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={busy || !ready || !confirmed || !cleanNote(sourceNote)}
              onClick={() => void submit()}
            >
              {busy ? "Saving…" : "Save"}
            </Button>
          )}
        </>
      }
    >
      <div className="rg-review">
        <p className="rg-total">
          {totals
            .filter(([total]) => total > 0)
            .map(([total, word]) => total.toLocaleString() + " " + word)
            .join(", ")}
        </p>
        {included.some((row) => row.original && row.original.name !== row.name) && (
          <p className="rg-info">
            New attendance and payment lists use the corrected name. Clearance keeps the verified
            name.
          </p>
        )}
        {archived > 0 && (
          <p className="rg-info">
            Archived students leave this list and new attendance and payment lists. Clearance and
            existing lists stay unchanged.
          </p>
        )}
        {save.error && (
          <p className="rg-problem" role="alert">
            {save.error}
          </p>
        )}
        {full && (
          <p className="rg-problem" role="alert">
            This term can hold 5,000 students, including archived students.
          </p>
        )}
        {missingReason && (
          <p className="rg-problem" role="alert">
            Give a reason for each correction or exclusion.
          </p>
        )}
        {unresolved && (
          <p className="rg-problem" role="alert">
            Fix the flagged rows or exclude them before saving.
          </p>
        )}
        {flagged.length > 0 && rows.length > 50 && (
          <Button
            onClick={() =>
              setPage(
                Math.floor((flagged.find((index) => index >= (page + 1) * 50) ?? flagged[0]) / 50),
              )
            }
          >
            Next flagged page
          </Button>
        )}
        {!included.length && (
          <p className="rg-problem" role="alert">
            Keep at least one student.
          </p>
        )}
        <ol className="rg-changes" start={page * 50 + 1} tabIndex={0} aria-label="Changes">
          {rows.slice(page * 50, page * 50 + 50).map((row, offset) => {
            const correction = settled[page * 50 + offset].correction.trim();
            const result = reviewed.get(page * 50 + offset + 1);
            const id = (correction || row.studentId.trim()).toUpperCase();
            const messages =
              result?.problems.map(
                (problem) => PREVIEW_PROBLEM_LABELS[problem] ?? problem.replaceAll("_", " "),
              ) ?? [];
            const local = problems.get(row.id);
            if (local && !row.exclude && !messages.length) messages.push(...Object.values(local));
            return (
              <li key={row.id}>
                <p>
                  <span className="rg-tag" data-state={row.exclude ? "Excluded" : marker(row)}>
                    {!row.exclude && <Icon name={rowIcons[marker(row)] ?? "edit"} />}
                    {row.exclude ? "Excluded" : marker(row)}
                  </span>{" "}
                  <strong>{row.name || "Missing name"}</strong>{" "}
                  <span className="rg-id">
                    {row.studentId !== id ? (row.studentId || "No ID") + " → " : ""}
                    {id}
                  </span>
                </p>
                {row.original
                  ? fields.slice(1).map(
                      (field) =>
                        row[field] !== row.original![field] && (
                          <div key={field}>
                            <span className="rg-id">{labels[field]}</span>{" "}
                            {row.original![field] || "—"} → {row[field] || "—"}
                          </div>
                        ),
                    )
                  : (row.program || row.year) && (
                      <div>
                        {(["program", "year"] as const)
                          .filter((field) => row[field])
                          .map((field) => labels[field] + " " + row[field])
                          .join(" · ")}
                      </div>
                    )}
                {row.original && row.original.archived !== row.archived && (
                  <div>{row.archived ? "Active → Archived" : "Archived → Active"}</div>
                )}
                {row.evidence && <div>Source · {row.evidence}</div>}
                {messages.length > 0 && <p className="rg-problem">{messages.join(". ")}</p>}
                {(result?.status === "needs_review" ||
                  row.exclude ||
                  row.sameStudent ||
                  row.correction ||
                  local?.studentId) &&
                  preview && (
                    <fieldset disabled={busy}>
                      {!row.original && !row.exclude && (
                        <TextField
                          label="Correct student ID"
                          value={row.correction}
                          onChange={(event) =>
                            change(row, {
                              sameStudent: false,
                              correction: event.currentTarget.value,
                            })
                          }
                        />
                      )}
                      {boot.roster.profiles &&
                        !row.original &&
                        !row.exclude &&
                        (row.sameStudent || result?.problems.includes("verified_name_conflict")) &&
                        (isSuperAdmin ? (
                          <CheckboxField
                            label="Same student, use this name"
                            checked={!!row.sameStudent}
                            onChange={(event) =>
                              change(row, { sameStudent: event.currentTarget.checked })
                            }
                          />
                        ) : (
                          <p>
                            If the ID is right, ask a council admin to add this student. Exclude the
                            row to save the rest.
                          </p>
                        ))}
                      <CheckboxField
                        label="Exclude from this save"
                        checked={row.exclude}
                        onChange={(event) =>
                          change(row, {
                            exclude: event.currentTarget.checked,
                            sameStudent: false,
                            correction: "",
                          })
                        }
                      />
                      {(row.exclude || row.correction || row.sameStudent) && (
                        <TextField
                          label="Reason"
                          maxLength={500}
                          value={row.reason}
                          onChange={(event) => change(row, { reason: event.currentTarget.value })}
                        />
                      )}
                    </fieldset>
                  )}
              </li>
            );
          })}
        </ol>
        {rows.length > 50 && (
          <div className="rg-pages">
            <Button size="sm" disabled={!page} onClick={() => setPage(page - 1)}>
              Previous changes
            </Button>
            <span>
              Page {page + 1} of {pages}
            </span>
            <Button size="sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
              Next changes
            </Button>
          </div>
        )}
        <TextField
          label="Source note"
          placeholder="Registrar’s December list"
          maxLength={200}
          value={sourceNote}
          disabled={busy}
          onChange={(event) => {
            setSourceNote(event.currentTarget.value);
            setConfirmed(false);
            if (
              event.currentTarget.value !== sourceNote &&
              rows.some((row) => row.exclude || row.correction || row.sameStudent)
            )
              save.setPreviewDirty(true);
          }}
        />
        <CheckboxField
          label="I checked the exact student IDs and approve these changes"
          checked={confirmed}
          disabled={busy || !ready}
          onChange={(event) => setConfirmed(event.currentTarget.checked)}
        />
      </div>
    </Dialog>
  );
}
