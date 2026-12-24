import { useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "../../ui/dialogs";
import { Button } from "../../ui/buttons";
import { TextField } from "../../ui/fields";
import { STUDENT_ID_EXAMPLE } from "@/domain/student-id";
import { fields, labels, entered, type Row, type issues } from "./draft";
import { editable } from "./grid-state";
import type { Jump } from "./grid";
import { PaginationBar } from "../../ui/pagination-bar";
import { Icon, rowIcons, rowStatus } from "./parts";

const pageSize = 40;

export function Phone({
  rows,
  extended,
  locked,
  problems,
  apply,
  createRow,
  dirty,
  jump,
  pick,
  selected,
}: {
  rows: Row[];
  extended: boolean;
  locked: boolean;
  problems: ReturnType<typeof issues>;
  apply: (updates: Row[]) => boolean;
  createRow: () => Row;
  dirty: (value: boolean) => void;
  jump: Jump | null;
  pick: (id: string) => void;
  selected: Set<string>;
}) {
  const [sheet, setSheet] = useState<Row | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [page, setPage] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const [adding, setAdding] = useState(false);
  const [warning, setWarning] = useState("");
  const [lastJump, setLastJump] = useState<Jump | null>(null);
  if (jump && jump !== lastJump) {
    setLastJump(jump);
    setWarning("");
    setAdding(!!jump.row);
    setSheet(jump.row ?? rows.find((row) => row.id === jump.id) ?? null);
  }
  const sheetId = sheet?.id;
  const readOnly = locked || !!(sheet?.original && !extended);
  const focusField = discarding
    ? null
    : adding
      ? "studentId"
      : jump && sheetId === jump.id
        ? jump.field
        : null;
  useLayoutEffect(() => {
    if (sheetId && focusField)
      document.querySelector<HTMLInputElement>('[data-phone-field="' + focusField + '"]')?.focus();
  }, [focusField, sheetId]);
  function open(row: Row, isNew = false) {
    setWarning("");
    setSheet(row);
    setAdding(isNew);
  }
  function close() {
    setDiscarding(false);
    setSheet(null);
    dirty(false);
  }
  function requestClose() {
    if (discarding) return setDiscarding(false);
    if (sheet && !readOnly) {
      const before = adding ? undefined : rows.find((row) => row.id === sheet.id);
      if (
        sheet.archived !== (before?.archived ?? false) ||
        fields.some((field) => sheet[field] !== (before?.[field] ?? ""))
      )
        return setDiscarding(true);
    }
    close();
  }
  function finish(another: boolean) {
    if (!sheet) return;
    if (!apply([sheet])) {
      setWarning("Review up to 2,000 changes before adding more.");
      return;
    }
    close();
    if (another) open(createRow(), true);
    if (adding) setPage(0);
  }
  return (
    <>
      <ul className="rg-people" ref={list}>
        {rows.slice(current * pageSize, (current + 1) * pageSize).map((row) => {
          const state = rowStatus(row);
          return (
            <li key={row.id} data-state={state}>
              <label>
                <input
                  type="checkbox"
                  className="admin-kit-field__check"
                  aria-label={"Select " + (row.studentId || row.name || "new student")}
                  checked={selected.has(row.id)}
                  onChange={() => pick(row.id)}
                />
              </label>
              <button type="button" onClick={() => open(row)}>
                <strong>{row.name || "Missing name"}</strong>
                <span>
                  {[row.studentId || "Missing ID", row.program, row.year]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {state && (
                  <small>
                    <Icon name={rowIcons[state]} />
                    {state}
                  </small>
                )}
                {problems.has(row.id) && <em>{Object.values(problems.get(row.id)!).join(" ")}</em>}
              </button>
            </li>
          );
        })}
      </ul>
      <PaginationBar
        page={current + 1}
        pageCount={pages}
        total={rows.length}
        pageSize={pageSize}
        onPageChange={(next) => {
          setPage(next - 1);
          list.current?.scrollIntoView({ block: "start" });
        }}
      />
      {sheet && (
        <Dialog
          key={sheet.id}
          open
          title={
            discarding
              ? "Discard changes?"
              : adding
                ? "Add student"
                : readOnly
                  ? "Student details"
                  : "Edit student"
          }
          onOpenChange={requestClose}
          focusView={discarding ? "discard" : "edit"}
          initialFocus={discarding ? "cancel" : "title"}
          description={
            readOnly || discarding
              ? undefined
              : "Nothing is saved until you choose Review and save."
          }
          footer={
            discarding ? (
              <>
                <Button data-dialog-cancel onClick={() => setDiscarding(false)}>
                  Keep editing
                </Button>
                <Button variant="danger" onClick={close}>
                  Discard changes
                </Button>
              </>
            ) : (
              <>
                <Button onClick={requestClose}>{readOnly ? "Close" : "Cancel"}</Button>
                {!readOnly && adding && (
                  <Button disabled={!entered(sheet)} onClick={() => finish(true)}>
                    Add another
                  </Button>
                )}
                {!readOnly && (
                  <Button
                    variant="primary"
                    disabled={!entered(sheet)}
                    onClick={() => finish(false)}
                  >
                    {adding ? "Add to list" : "Keep changes"}
                  </Button>
                )}
              </>
            )
          }
        >
          {discarding ? (
            <p>Changes made in this student form will be lost.</p>
          ) : (
            <div className="rg-fields">
              {warning && (
                <p className="rg-problem" role="alert">
                  {warning}
                </p>
              )}
              {(extended ? fields : fields.slice(0, 2)).map((field) => (
                <TextField
                  key={field}
                  label={labels[field]}
                  data-phone-field={field}
                  hint={
                    field === "studentId" && !sheet.original
                      ? "Year, semester, number: " + STUDENT_ID_EXAMPLE
                      : undefined
                  }
                  value={sheet[field]}
                  readOnly={readOnly || !editable(sheet, field, extended)}
                  error={problems.get(sheet.id)?.[field]}
                  onChange={(event) => {
                    dirty(true);
                    setSheet({ ...sheet, [field]: event.currentTarget.value });
                  }}
                />
              ))}
              {sheet.original && extended && !readOnly && (
                <Button
                  onClick={() => {
                    dirty(true);
                    setSheet({ ...sheet, archived: !sheet.archived });
                  }}
                >
                  {sheet.archived ? "Restore student" : "Archive student"}
                </Button>
              )}
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
