import { useState } from "react";
import { Button } from "../../ui/buttons";
import { Dialog } from "../../ui/dialogs";
import { labels, type Row } from "./draft";

const details = ["name", "program", "year", "archived"] as const;
type Conflict = { index: number; field: Exclude<(typeof details)[number], "archived"> };
type Comparison = { rows: Row[]; conflicts: Conflict[] };

/** Start from current records. Carry over only fields the officer actually edited. */
export function compareDraft(draft: Row[], saved: Row[]): Comparison | null {
  const latest = new Map(saved.map((row) => [row.id, row]));
  const conflicts: Conflict[] = [];
  const rows: Row[] = [];
  for (const [index, row] of draft.entries()) {
    if (!row.original) {
      rows.push(row);
      continue;
    }
    const current = latest.get(row.id);
    if (!current) return null;
    if (row.revision === current.revision) {
      rows.push(row);
      continue;
    }
    const next = { ...current, evidence: row.evidence };
    for (const field of details) {
      if (row[field] === row.original[field]) continue;
      if (
        field !== "archived" &&
        current[field] !== row.original[field] &&
        current[field] !== row[field]
      )
        conflicts.push({ index, field });
      if (field === "archived") next.archived = row.archived;
      else next[field] = row[field];
    }
    rows.push(next);
  }
  return { rows, conflicts };
}

export function ResolveConflicts({
  comparison,
  cancel,
  finish,
}: {
  comparison: Comparison;
  cancel: () => void;
  finish: (rows: Row[]) => void;
}) {
  const [choices, setChoices] = useState<boolean[]>([]);
  const { rows, conflicts } = comparison;
  const { index, field } = conflicts[choices.length];
  const row = rows[index];
  function choose(useLatest: boolean) {
    const decisions = [...choices, useLatest];
    if (decisions.length < conflicts.length) return setChoices(decisions);
    const resolved = [...rows];
    conflicts.forEach(({ index, field }, i) => {
      if (decisions[i])
        resolved[index] = { ...resolved[index], [field]: rows[index].original![field] };
    });
    finish(resolved);
  }
  return (
    <Dialog
      open
      title="Compare changes"
      onOpenChange={cancel}
      focusView={String(choices.length)}
      description="You and another editor changed the same detail. Choose which value to keep in your draft. Cancel leaves your draft unchanged."
      footer={
        <>
          <Button onClick={cancel}>Cancel</Button>
          <Button onClick={() => choose(true)}>Use latest</Button>
          <Button variant="primary" onClick={() => choose(false)}>
            Keep mine
          </Button>
        </>
      }
    >
      <div className="rg-comparison" aria-live="polite" aria-atomic="true">
        <strong>
          Conflict {choices.length + 1} of {conflicts.length} · {row.studentId}
        </strong>
        <p>{labels[field]}</p>
        <p>Latest · {row.original![field] || "Blank"}</p>
        <p>Mine · {row[field] || "Blank"}</p>
      </div>
    </Dialog>
  );
}
