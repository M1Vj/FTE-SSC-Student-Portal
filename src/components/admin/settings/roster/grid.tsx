import { flushSync } from "react-dom";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { STUDENT_ID_EXAMPLE } from "@/domain/student-id";
import { fields, labels, type Row, type Field, type issues } from "./draft";
import {
  copyRange,
  editable,
  insertion,
  marker,
  rectangle,
  single,
  transform,
  type Range,
  type Point,
} from "./grid-state";
import { Icon, rowIcons, rowStatus } from "./parts";

// Matches --rg-row in admin-page-roster.css. Touch screens use the phone list instead.
const rowHeight = 34;
const overscan = 6;
const clamp = (index: number, last: number) => Math.min(Math.max(index, 0), Math.max(last, 0));
type Editor = { row: Row; field: Field; value: string };
/** `row` marks a request to start a new student there. */
export type Jump = { id: string; field: Field; row?: Row };
function onResize(update: () => void) {
  window.addEventListener("resize", update);
  return () => window.removeEventListener("resize", update);
}
export function Grid({
  rows,
  directory,
  extended,
  locked,
  problems,
  createRow,
  apply,
  undo,
  dirty,
  notify,
  selection,
  select,
  sort,
  jump,
  sortBy,
  status,
  idle,
  problemAction,
  empty,
}: {
  rows: Row[];
  directory: Row[];
  extended: boolean;
  locked: boolean;
  problems: ReturnType<typeof issues>;
  createRow: () => Row;
  apply: (rows: Row[]) => boolean;
  undo: (redo: boolean) => void;
  dirty: (value: boolean) => void;
  notify: (message: string) => void;
  selection: Range;
  select: (range: Range) => void;
  sort: (field: Field) => void;
  jump: Jump | null;
  sortBy?: { field: Field; descending: boolean };
  status: string;
  idle: boolean;
  problemAction: ReactNode;
  empty: ReactNode;
}) {
  const id = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const dragging = useRef<"cells" | "rows" | null>(null);
  const ending = useRef(false);
  const leaving = useRef(false);
  const newEntry = useRef<string | null>(null);
  const handled = useRef<Jump | null>(null);
  const afterCommit = useRef<Jump | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [adding, setAdding] = useState<Jump | null>(null);
  if (jump?.row && jump !== adding) {
    setAdding(jump);
    setEditor({ row: jump.row, field: jump.field, value: "" });
  }
  const [first, setFirst] = useState(0);
  const visibleRows = useSyncExternalStore(
    onResize,
    () => Math.ceil(window.innerHeight / rowHeight),
    () => 22,
  );
  const columns = extended ? fields : fields.slice(0, 2);
  const lastColumn = columns.length - 1;
  const lastRow = rows.length - 1;
  const active = {
    row: clamp(selection.end.row, lastRow),
    column: clamp(selection.end.column, lastColumn),
  };
  const current = rows[active.row];
  const bounds = rectangle(selection);
  const cellId = (row: number, column: number) => id + "-" + row + "-" + column;
  function move(point: Point, extend = false) {
    const end = { row: clamp(point.row, lastRow), column: clamp(point.column, lastColumn) };
    select(extend ? { anchor: selection.anchor, end } : single(end));
    const grid = viewport.current;
    if (!grid) return;
    grid.focus({ preventScroll: true });
    const start = end.row * rowHeight;
    if (start < grid.scrollTop) grid.scrollTop = start;
    else if (start + 2 * rowHeight > grid.scrollTop + grid.clientHeight)
      grid.scrollTop = Math.max(0, start + 2 * rowHeight - grid.clientHeight);
    setFirst(Math.floor(grid.scrollTop / rowHeight));
  }
  function start(row: Row, field: Field, value = row[field]) {
    if (locked) return;
    if (!editable(row, field, extended)) {
      notify(
        extended
          ? "Saved IDs are fixed. Choose a different column."
          : "Saved students are read only here.",
      );
      return;
    }
    ending.current = false;
    dirty(true);
    setEditor({ row, field, value });
  }
  function closeEditor() {
    ending.current = true;
    setEditor(null);
    dirty(false);
  }
  function commit() {
    if (!editor || ending.current) return true;
    const { row, field, value } = editor;
    if (value !== row[field]) {
      const next = { ...(row === insertion ? createRow() : row), [field]: value };
      if (!apply([next])) return false;
      if (row === insertion) newEntry.current = next.id;
    }
    closeEditor();
    return true;
  }
  function selectRow(row: number, extend = false) {
    const anchor = extend ? selection.anchor.row : row;
    move({ row, column: 0 });
    select({ anchor: { row: anchor, column: lastColumn }, end: { row, column: 0 } });
  }
  function selectAll() {
    const start = Number(rows[0] === insertion);
    if (lastRow < start) return;
    select({ anchor: { row: start, column: 0 }, end: { row: lastRow, column: lastColumn } });
  }
  function pressRow(event: PointerEvent, index: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    if (!commit()) return;
    if (rows[index] === insertion) {
      move({ row: index, column: 0 });
      start(insertion, "studentId");
      return;
    }
    dragging.current = "rows";
    selectRow(index, event.shiftKey);
  }
  useLayoutEffect(() => {
    if (afterCommit.current) {
      const target = afterCommit.current;
      afterCommit.current = null;
      const index = rows.findIndex((item) => item.id === target.id);
      move({ row: Math.max(0, index), column: fields.indexOf(target.field) });
      return;
    }
    if (!jump || jump === handled.current) return;
    const row = rows.findIndex((item) => item.id === jump.id);
    if (row < 0) return;
    handled.current = jump;
    if (jump.row) {
      // The new row's input already has focus, so the grid must not take it back.
      ending.current = false;
      select(single({ row, column: fields.indexOf(jump.field) }));
      viewport.current?.scrollTo?.({ top: 0 });
      return;
    }
    move({ row, column: fields.indexOf(jump.field) });
    viewport.current?.scrollIntoView?.({ block: "nearest" });
  });
  function change(action: "clear" | "fill" | "paste", text?: string) {
    if (locked || !current) return;
    try {
      const { updates, skipped, notice } = transform(
        rows,
        selection,
        action,
        extended,
        createRow,
        text,
        directory,
      );
      if (updates.length && !apply(updates)) return;
      if (!skipped) notify(notice);
      else
        notify(
          "Skipped " + skipped + (extended ? " fixed student ID cells." : " read-only cells."),
        );
      if (editor) {
        closeEditor();
        viewport.current?.focus();
      }
    } catch (error) {
      notify((error as Error).message);
    }
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!current) return;
    if (
      !editor &&
      (event.key === "Dead" ||
        event.key === "Process" ||
        event.keyCode === 229 ||
        event.nativeEvent.isComposing)
    ) {
      flushSync(() => start(current, columns[active.column], ""));
      return;
    }
    if (event.nativeEvent.isComposing) return;
    const { key, shiftKey } = event;
    if (!editor && leaving.current && key === "Tab") {
      leaving.current = false;
      return;
    }
    leaving.current = false;
    const command = event.ctrlKey || event.metaKey;
    const step = shiftKey ? -1 : 1;
    const { row, column } = active;
    if (editor) {
      if (!["Tab", "Enter", "Escape"].includes(key)) return;
      event.preventDefault();
      if (key !== "Escape" && !commit()) return;
      if (key === "Escape") {
        closeEditor();
        move(active);
        return;
      }
      if (editor.row.id === newEntry.current && key === "Enter" && !shiftKey) {
        newEntry.current = null;
        move({ row: 0, column: 0 });
        return;
      }
      if (editor.row === insertion) {
        if (key === "Tab" && column + step <= lastColumn && column + step >= 0) {
          if (editor.value && newEntry.current)
            afterCommit.current = { id: newEntry.current, field: columns[column + step] };
          else select(single({ row: 0, column: column + step }));
          viewport.current?.focus();
        } else move({ row: 0, column: 0 });
        return;
      }
    }
    if (command && ["z", "y", "a", "d"].includes(key.toLowerCase())) {
      event.preventDefault();
      switch (key.toLowerCase()) {
        case "z":
          undo(shiftKey);
          break;
        case "y":
          undo(true);
          break;
        case "a":
          selectAll();
          break;
        case "d":
          change("fill");
          break;
      }
      return;
    }
    if (!editor && key === " " && shiftKey && current !== insertion) {
      event.preventDefault();
      selectRow(row);
      return;
    }
    const page = Math.max(1, Math.floor(event.currentTarget.clientHeight / rowHeight) - 1);
    const destinations: Record<string, Point> = {
      ArrowLeft: { row, column: column - 1 },
      ArrowRight: { row, column: column + 1 },
      ArrowUp: { row: row - 1, column },
      ArrowDown: { row: row + 1, column },
      Home: { row: command ? 0 : row, column: 0 },
      End: { row: command ? lastRow : row, column: lastColumn },
      PageUp: { row: row - page, column },
      PageDown: { row: row + page, column },
      Enter: { row: row + step, column },
      Tab:
        column + step < 0
          ? { row: row - 1, column: lastColumn }
          : column + step > lastColumn
            ? { row: row + 1, column: 0 }
            : { row, column: column + step },
    };
    if (Object.hasOwn(destinations, key)) {
      if (
        !editor &&
        key === "Tab" &&
        ((row === lastRow && column === lastColumn && !shiftKey) ||
          (row === 0 && column === 0 && shiftKey))
      )
        return;
      event.preventDefault();
      move(destinations[key], shiftKey && key !== "Tab" && key !== "Enter");
    } else if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      change("clear");
    } else if (key === "F2" || (!command && !event.altKey && key.length === 1)) {
      event.preventDefault();
      start(current, columns[column], key === "F2" ? undefined : key);
    } else if (key === "Escape") {
      leaving.current = true;
      move(active);
    }
  }

  // The active descendant and its editor stay mounted outside the visible window.
  const indices = new Set<number>();
  for (
    let index = Math.max(0, first - overscan);
    index <= Math.min(first + visibleRows + overscan, lastRow);
    index++
  )
    indices.add(index);
  if (current) indices.add(active.row);
  const activeProblem = current && problems.get(current.id)?.[columns[active.column]];
  return (
    <>
      <div
        ref={viewport}
        role="grid"
        aria-label="Student roster"
        aria-describedby={id + "-help"}
        aria-rowcount={rows.length + 1}
        aria-colcount={columns.length}
        aria-multiselectable="true"
        aria-readonly={locked}
        aria-activedescendant={current ? cellId(active.row, active.column) : undefined}
        tabIndex={editor ? -1 : 0}
        className="rg-grid"
        data-extended={extended}
        data-idle={idle}
        onScroll={(event) => setFirst(Math.floor(event.currentTarget.scrollTop / rowHeight))}
        onCompositionStart={() => {
          if (!editor && current) flushSync(() => start(current, columns[active.column], ""));
        }}
        onKeyDown={navigate}
        onCopy={(event) => {
          if (editor || !current) return;
          event.preventDefault();
          event.clipboardData.setData("text/plain", copyRange(rows, selection));
        }}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text/plain");
          if (editor && !/[\t\n\r]/.test(text)) return;
          event.preventDefault();
          if (editor && editor.value !== editor.row[editor.field]) {
            notify("Finish editing this cell with Enter before pasting a list.");
            return;
          }
          change("paste", text);
        }}
        onPointerUp={() => {
          dragging.current = null;
        }}
      >
        <div role="row" aria-rowindex={1} className="rg-columns">
          <div
            aria-hidden="true"
            className="rg-gutter"
            title="Select all"
            onPointerDown={(event) => {
              event.preventDefault();
              if (!commit()) return;
              viewport.current?.focus({ preventScroll: true });
              selectAll();
            }}
          />
          {columns.map((field) => (
            <div
              key={field}
              role="columnheader"
              aria-sort={
                sortBy?.field === field ? (sortBy.descending ? "descending" : "ascending") : "none"
              }
            >
              <button type="button" tabIndex={-1} onClick={() => sort(field)}>
                {labels[field]}
                <Icon name={sortBy?.field !== field ? "sort" : sortBy.descending ? "down" : "up"} />
              </button>
            </div>
          ))}
        </div>
        <div role="presentation" style={{ height: rows.length * rowHeight, position: "relative" }}>
          {[...indices]
            .sort((first, second) => first - second)
            .map((index) => {
              const row = rows[index];
              const state =
                row === insertion
                  ? editor?.row === insertion && editor.value
                    ? "Adding"
                    : "New"
                  : rowStatus(row);
              const unsaved = row !== insertion && marker(row);
              const flagged = problems.has(row.id);
              return (
                <div
                  role="row"
                  key={row.id}
                  aria-rowindex={index + 2}
                  data-row={row.id}
                  data-state={state}
                  data-unsaved={unsaved ? true : undefined}
                  className="rg-line"
                  style={{ top: index * rowHeight }}
                >
                  <div
                    aria-hidden="true"
                    className="rg-gutter"
                    data-problem={flagged || undefined}
                    onPointerDown={(event) => pressRow(event, index)}
                    onPointerEnter={(event) => {
                      if (dragging.current === "rows" && event.buttons === 1)
                        selectRow(index, true);
                    }}
                  >
                    {flagged ? (
                      "!"
                    ) : row === insertion ? (
                      <Icon name="add" />
                    ) : unsaved ? (
                      <Icon name={rowIcons[unsaved]} />
                    ) : (
                      index + Number(rows[0] !== insertion)
                    )}
                  </div>
                  {columns.map((field, column) => {
                    const problem = problems.get(row.id)?.[field];
                    const editing = editor?.row.id === row.id && editor.field === field;
                    const selected =
                      index >= bounds.top &&
                      index <= bounds.bottom &&
                      column >= bounds.left &&
                      column <= bounds.right;
                    const label = labels[field] + " for " + (row.studentId || "new student");
                    const hint =
                      row !== insertion
                        ? ""
                        : field === "studentId"
                          ? STUDENT_ID_EXAMPLE
                          : labels[field];
                    const text = row[field] || hint;
                    return (
                      <div
                        key={field}
                        role="gridcell"
                        id={cellId(index, column)}
                        data-column={field}
                        data-active={index === active.row && column === active.column}
                        aria-selected={selected}
                        aria-readonly={locked || !editable(row, field, extended)}
                        aria-invalid={!!problem}
                        // Voice control matches the visible text, so it comes first and unbroken.
                        aria-label={[
                          [text, column === 0 && state].filter(Boolean).join(" "),
                          label,
                          problem,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                        title={problem || row[field]}
                        onPointerDown={(event) => {
                          if (editing || event.button !== 0) return;
                          event.preventDefault();
                          if (!commit()) return;
                          // An insertion or filter match can move the clicked row during commit.
                          if (editor && !event.shiftKey)
                            afterCommit.current = { id: row.id, field };
                          leaving.current = false;
                          dragging.current = "cells";
                          move({ row: index, column }, event.shiftKey);
                        }}
                        onPointerEnter={(event) => {
                          if (dragging.current === "cells" && event.buttons === 1)
                            move({ row: index, column }, true);
                        }}
                        onDoubleClick={() => {
                          if (!editing) start(row, field);
                        }}
                      >
                        {editing ? (
                          <input
                            autoFocus
                            tabIndex={-1}
                            aria-label={label}
                            placeholder={hint}
                            value={editor.value}
                            onBlur={commit}
                            onChange={(event) =>
                              setEditor({ ...editor, value: event.currentTarget.value })
                            }
                          />
                        ) : (
                          <>
                            <span>{text || "—"}</span>
                            {column === 0 && state && (
                              <>
                                {" "}
                                <small>{state}</small>
                              </>
                            )}
                            {problem && <strong aria-hidden="true">!</strong>}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
        </div>
      </div>
      {empty}
      <div className="rg-foot">
        {problemAction}
        <p role="status">{[activeProblem, status].filter(Boolean).join(" ")}</p>
        <p id={id + "-help"} className="rg-help">
          {locked
            ? "Shift + arrows to select · Ctrl or ⌘ + C to copy · Esc, then Tab to leave the table"
            : "Type or press F2 to edit · Shift + arrows to select · Ctrl or ⌘ + D to fill down · Esc, then Tab to leave the table"}
        </p>
      </div>
    </>
  );
}
