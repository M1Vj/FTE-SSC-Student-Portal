import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "../../ui/buttons";
import { Dialog } from "../../ui/dialogs";
import { CheckboxField, FileField, SelectField, TextareaField } from "../../ui/fields";
import { PaginationBar } from "../../ui/pagination-bar";
import { ScrollTable } from "../../ui/scroll-table";
import { fields, issues, labels, type Row } from "./draft";
import { combine, materialize, merge, reconcile, type Outcome } from "./grid-state";
import { count, Icon, rowIcons } from "./parts";
import { STUDENT_ID_EXAMPLE } from "@/domain/student-id";
import { cleanNote } from "./request";
import { CsvImportGuide } from "../../shared/csv-import-guide";
import { MAX_ROSTER_PREVIEW_ROWS } from "@/domain/student-roster-import";
import {
  MAX_ROSTER_BATCH_ROWS,
  MAX_ROSTER_FILE_BYTES,
  buildRosterCsvTemplate,
  columnIndexToLetters,
  detectRosterColumns,
  mapRosterSheetRows,
  parseRosterFileBytes,
  parseRosterPaste,
  RosterFileParseError,
  type ParsedRosterWorkbook,
  type RosterColumnMapping,
} from "@/domain/roster-file-parser";

const PAGE_SIZE = 25;
const NAMED_UNUSED_COLUMNS = 6;
const maxStudents = MAX_ROSTER_PREVIEW_ROWS.toLocaleString();

function fileBatchLabel(index: number, rowCount: number) {
  const start = index * MAX_ROSTER_BATCH_ROWS + 1;
  const end = Math.min((index + 1) * MAX_ROSTER_BATCH_ROWS, rowCount);
  const range =
    start === end
      ? `row ${start.toLocaleString()}`
      : `rows ${start.toLocaleString()}–${end.toLocaleString()}`;
  return `Batch ${index + 1} (${range})`;
}

type ColumnKey = Extract<keyof RosterColumnMapping, `${string}Column`>;
const nameColumns = {
  full: [["fullNameColumn", "Full name column"]],
  split: [
    ["lastNameColumn", "Last name column"],
    ["firstNameColumn", "First name column"],
    ["middleNameColumn", "Middle name column (optional)"],
    ["suffixColumn", "Suffix column (optional)"],
  ],
} as const satisfies Record<string, readonly (readonly [ColumnKey, string])[]>;
const detailColumns = [
  ["programColumn", "Program column"],
  ["yearColumn", "Year column"],
] as const;

type PreviewRow = Outcome & { problem: string };
const isChange = ({ state }: Outcome) => state === "Added" || state === "Edited";
const order = (item: PreviewRow) => (item.problem ? 0 : isChange(item) ? 1 : 2);

function describe(rows: PreviewRow[], missing: number) {
  const total = (state: Outcome["state"]) =>
    rows.filter((item) => !item.problem && item.state === state).length;
  const blocked = rows.filter((item) => item.state === "Unavailable").length;
  const counted = [
    [total("Added"), "added"],
    [total("Edited"), "edited"],
    [total("Unchanged"), "unchanged"],
    [rows.filter((item) => item.problem).length - blocked, "to fix"],
    [blocked, "cannot be changed yet"],
  ] as const;
  const text = counted
    .filter(([amount]) => amount > 0)
    .map(([amount, words]) => amount.toLocaleString() + " " + words)
    .join(", ");
  return (
    (text || "No students found") +
    "." +
    (missing > 0
      ? ` ${count(missing, "saved student")} not in this list ${missing === 1 ? "stays" : "stay"} unchanged.`
      : "")
  );
}

function Result({ item: { state, row, problem } }: { item: PreviewRow }) {
  if (problem)
    return (
      <span className="rg-problem">
        <strong aria-hidden="true">!</strong> {problem}
      </span>
    );
  return (
    <span className="rg-tag" data-state={state}>
      {rowIcons[state] && <Icon name={rowIcons[state]} />}
      {state}
      {row.archived && " (archived)"}
    </span>
  );
}

function PreviewTable({ rows, extended }: { rows: PreviewRow[]; extended: boolean }) {
  const [requested, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(requested, pages);
  return (
    <div className="rg-preview">
      <ScrollTable
        key={page}
        caption="Students in this list"
        rowDensity="single"
        rows={rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
        rowKey={(item) => item.row.id}
        rowLabel={(item) => item.row.studentId}
        columns={[
          ...(extended ? fields : fields.slice(0, 2)).map((field) => ({
            key: field,
            header: labels[field],
            render: (item: PreviewRow) => (
              <span data-column={field}>{item.row[field].trim() || "—"}</span>
            ),
          })),
          {
            key: "result",
            header: "Result",
            render: (item) => <Result item={item} />,
          },
        ]}
        mobile={{
          primary: (item) => item.row.name.trim() || "Missing name",
          meta: (item) => (
            <>
              {[item.row.studentId.trim() || "Missing ID", item.row.program, item.row.year]
                .filter(Boolean)
                .join(" · ")}
              {item.problem && <Result item={item} />}
            </>
          ),
          trailing: (item) => !item.problem && <Result item={item} />,
        }}
        emptyState={null}
      />
      <PaginationBar
        page={page}
        pageCount={pages}
        total={rows.length}
        pageSize={PAGE_SIZE}
        onPageChange={setPage}
      />
    </div>
  );
}

function Alert({ children }: { children: ReactNode }) {
  return (
    <p className="rg-problem" role="alert">
      {children}
    </p>
  );
}

type Source = { book: ParsedRosterWorkbook; mapping: RosterColumnMapping; pasted: boolean };

export function ImportFile({
  rows,
  saved,
  createRow,
  onLoad,
  setParsingFile,
  parsingFile,
  setPending,
  open,
  onClose,
  extended,
}: {
  rows: Row[];
  saved: Row[];
  createRow: (init?: Partial<Row>) => Row;
  onLoad: (rows: Row[], message: string, file?: { name: string; batch: string | null }) => void;
  setParsingFile: (value: boolean) => void;
  parsingFile: boolean;
  setPending: (pending: boolean) => void;
  open: boolean;
  onClose: () => void;
  extended: boolean;
}) {
  const [source, setSource] = useState<Source | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [fileBatch, setFileBatch] = useState(0);
  const [replaceUnsaved, setReplaceUnsaved] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const loaded = useRef(false);
  const readVersion = useRef(0);

  const { book, mapping, pasted = false } = source ?? {};
  const fromFile = !!book && !pasted;
  useEffect(() => {
    if (fromFile) status.current?.focus();
  }, [book, fromFile]);

  function start(next: Source | null) {
    setSource(next);
    setFileBatch(0);
    setReplaceUnsaved(false);
    if (next) {
      const { studentIdColumn, nameMode, fullNameColumn, hasHeader } = next.mapping;
      setAdjusting(
        studentIdColumn < 0 ||
          (nameMode === "full" && fullNameColumn < 0) ||
          (!next.pasted && !hasHeader),
      );
    }
  }
  function focusChooser() {
    requestAnimationFrame(() => content.current?.querySelector("button")?.focus());
  }
  function reset() {
    start(null);
    setText("");
    setError("");
    setPending(false);
  }
  function changeText(value: string) {
    setText(value);
    setError("");
    setPending(!!value.trim());
    if (!value.trim()) return start(null);
    try {
      const parsed = parseRosterPaste(value);
      start({ book: parsed, mapping: parsed.suggestedMapping, pasted: true });
    } catch (problem) {
      start(null);
      setError((problem as Error).message);
    }
  }
  async function readFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    const version = ++readVersion.current;
    setError("");
    setParsingFile(true);
    try {
      const bytes = await file.arrayBuffer();
      if (version !== readVersion.current) return;
      const parsed = await parseRosterFileBytes(new Uint8Array(bytes), file.name);
      if (version !== readVersion.current) return;
      start({ book: parsed, mapping: parsed.suggestedMapping, pasted: false });
      setPending(true);
    } catch (problem) {
      if (version !== readVersion.current) return;
      setError(
        problem instanceof RosterFileParseError
          ? problem.message
          : "Could not read that file. Choose an Excel (.xlsx) or CSV (.csv) file.",
      );
      focusChooser();
    } finally {
      if (version === readVersion.current) setParsingFile(false);
      input.value = "";
    }
  }
  function adjust(patch: Partial<RosterColumnMapping>) {
    setReplaceUnsaved(false);
    if (source) setSource({ ...source, mapping: { ...source.mapping, ...patch } });
  }

  const sheet = book && mapping ? book.sheets[mapping.sheetIndex] : undefined;
  const mapped = useMemo(
    () => (sheet && mapping ? mapRosterSheetRows(sheet, mapping) : null),
    [sheet, mapping],
  );
  const tooLong = !!mapped?.exceedsLimit;
  const rowCount = mapped?.rows.length ?? 0;
  const batchCount = Math.ceil(rowCount / MAX_ROSTER_BATCH_ROWS);
  const batchIndex = fileBatch < batchCount ? fileBatch : 0;
  const comparison = useMemo(() => {
    if (!mapped || mapped.exceedsLimit) return null;
    const incoming = mapped.rows.map(({ studentId, name, program, year, evidence }) => ({
      studentId,
      name,
      evidence,
      ...(extended ? { program, year } : {}),
    }));
    const first = batchIndex * MAX_ROSTER_BATCH_ROWS;
    const result = reconcile(
      combine(saved, rows),
      incoming.slice(first, first + MAX_ROSTER_BATCH_ROWS),
      extended,
      incoming,
      replaceUnsaved,
    );
    const outcomes = result.outcomes.map((item, index) =>
      item.row.id ? item : { ...item, row: { ...item.row, id: "new-" + index } },
    );
    let problems: ReturnType<typeof issues> = new Map();
    let full = false;
    try {
      problems = issues(
        merge(
          rows,
          outcomes.filter(isChange).map((item) => item.row),
        ),
        new Set(saved.map((row) => row.studentId)),
      );
    } catch {
      full = true;
    }
    const preview = outcomes
      .map((item) => ({
        ...item,
        problem:
          item.state === "Unavailable"
            ? "Saved students cannot be changed here yet."
            : Object.values(problems.get(item.row.id) ?? {}).join(" "),
      }))
      .sort((first, second) => order(first) - order(second));
    return { ...result, preview, full, text: describe(preview, result.missing) };
  }, [mapped, rows, saved, batchIndex, extended, replaceUnsaved]);

  const studentColumns: ColumnKey[] = mapping
    ? [
        "studentIdColumn",
        ...nameColumns[mapping.nameMode].map(([key]) => key),
        ...(extended ? detailColumns.map(([key]) => key) : []),
      ]
    : [];
  const chosen = studentColumns.map((key) => mapping![key]).filter((column) => column >= 0);
  const overlapping = new Set(chosen).size !== chosen.length;
  const oversized = !!comparison?.preview.some(({ row }) =>
    fields.some((field) => row[field].length > 200),
  );
  const headings = mapping?.hasHeader ? sheet?.rows[mapping.headerRowIndex] : undefined;
  const heading = (column: number) => (headings?.[column] ?? "").trim();
  const columns = Array.from({ length: sheet?.columnCount ?? 0 }, (_, column) => column);
  const firstRow = mapping?.hasHeader ? mapping.headerRowIndex + 1 : 0;
  const unused = columns
    .filter(
      (column) =>
        !chosen.includes(column) &&
        column !== mapping?.evidenceColumn &&
        sheet?.rows.some((row, index) => index >= firstRow && !!row[column]?.trim()),
    )
    .map((column) => heading(column) || "Column " + columnIndexToLetters(column));
  const unusedText =
    unused.slice(0, NAMED_UNUSED_COLUMNS).join(", ") +
    (unused.length > NAMED_UNUSED_COLUMNS
      ? ` and ${unused.length - NAMED_UNUSED_COLUMNS} more`
      : "");

  const changes = comparison?.updates.length ?? 0;
  const canLoad = changes > 0 && !comparison?.full && !overlapping && !oversized;

  function close(added = false) {
    readVersion.current++;
    setParsingFile(false);
    loaded.current = added;
    setReplaceUnsaved(false);
    // A longer list stays ready so its next batch can follow this one.
    if (batchCount < 2 || tooLong) reset();
    onClose();
  }
  function load() {
    if (!book || !comparison || !canLoad) return;
    onLoad(
      merge(rows, materialize(comparison.updates, createRow)),
      comparison.text +
        " Choose Review and save to check the list." +
        (batchCount > 1 ? " Import list still has the other batches." : ""),
      pasted
        ? undefined
        : {
            name: cleanNote(book.fileName),
            batch: rows.length
              ? null
              : `${fileBatchLabel(batchIndex, rowCount)} from ${book.fileName}`,
          },
    );
    close(true);
  }

  function columnField(key: ColumnKey, label: string) {
    if (!mapping) return null;
    return (
      <SelectField
        key={key}
        label={label}
        value={mapping[key]}
        onChange={(event) => {
          const column = Number(event.currentTarget.value);
          adjust({
            ...(column >= 0 && column === mapping.evidenceColumn ? { evidenceColumn: -1 } : {}),
            [key]: column,
          });
        }}
      >
        <option value={-1}>None</option>
        {columns.map((column) => (
          <option key={column} value={column}>
            {heading(column)
              ? columnIndexToLetters(column) + ": " + heading(column)
              : "Column " + columnIndexToLetters(column)}
          </option>
        ))}
      </SelectField>
    );
  }

  if (!open) return null;
  const pasting = !!text.trim();
  return (
    <Dialog
      open
      title="Import list"
      size="lg"
      onOpenChange={() => close()}
      returnFocus={() =>
        loaded.current ? document.querySelector<HTMLElement>(".rg-grid, .rg-people button") : null
      }
      footer={
        <>
          {fromFile ? (
            <Button
              onClick={() => {
                reset();
                focusChooser();
              }}
            >
              Choose another file
            </Button>
          ) : (
            <Button onClick={() => close()}>Cancel</Button>
          )}
          {source && (
            <Button variant="primary" disabled={!canLoad} onClick={load}>
              {changes ? "Load " + count(changes, "change") : "Nothing to load"}
            </Button>
          )}
        </>
      }
    >
      <div className="rg-import" ref={content}>
        {!fromFile && !pasting && (
          <>
            <FileField
              label="Import Excel (.xlsx) or CSV file"
              hint={`Up to ${MAX_ROSTER_FILE_BYTES / 1024 / 1024} MB and ${maxStudents} students.`}
              accept=".xlsx,.csv,.tsv"
              maxBytes={MAX_ROSTER_FILE_BYTES}
              disabled={parsingFile}
              error={error}
              onChangeCapture={(event) => {
                const input = event.currentTarget;
                const name = input.files?.[0]?.name;
                if (!name || /\.(xlsx|csv|tsv)$/i.test(name)) return;
                // Plain words instead of the kit's list of accepted types. The kit then sees no file.
                input.value = "";
                setError(
                  /\.xls$/i.test(name)
                    ? "Save this older Excel file as .xlsx or .csv, then choose it again."
                    : "Choose an Excel (.xlsx) or CSV (.csv) file.",
                );
              }}
              onFilesChange={(files) => {
                if (files.length) setError("");
              }}
              onChange={(event) => void readFile(event.currentTarget)}
            />
            <p className="rg-or">or</p>
          </>
        )}
        {!fromFile && (
          <TextareaField
            key="paste"
            label="Paste from Excel or Google Sheets"
            hint={`Copy the headings too, or use this order: ${(extended
              ? fields
              : fields.slice(0, 2)
            )
              .map((field) => labels[field])
              .join(", ")}. New student IDs look like ${STUDENT_ID_EXAMPLE}.`}
            rows={5}
            disabled={parsingFile}
            spellCheck={false}
            value={text}
            error={pasting ? error : undefined}
            onChange={(event) => changeText(event.currentTarget.value)}
          />
        )}
        {fromFile && (
          <p className="rg-file">
            <strong>{book.fileName}</strong>
            {!tooLong && " " + count(rowCount, "student") + " found"}
          </p>
        )}
        <p className="rg-result" role="status" tabIndex={-1} ref={status}>
          {parsingFile ? "Reading the file…" : comparison?.text}
        </p>
        {tooLong && (
          <Alert>
            {`This list has more than ${maxStudents} rows. Split it into lists of ${maxStudents} or fewer students.`}
          </Alert>
        )}
        {comparison?.full && (
          <Alert>
            Save or discard some changes first. You can review up to 2,000 changes at once.
          </Alert>
        )}
        {overlapping && <Alert>Choose a different column for each student field.</Alert>}
        {oversized && (
          <Alert>
            A cell has more than 200 characters. Fix the list or check the columns before loading
            it.
          </Alert>
        )}
        {unused.length > 0 && <p className="rg-unused">Not used: {unusedText}.</p>}
        {!!mapped?.skippedBlankRows && (
          <p className="rg-unused">
            Left out: {count(mapped.skippedBlankRows, "row")} without an ID or name.
          </p>
        )}
        {batchCount > 1 && !tooLong && (
          <SelectField
            label="Batch"
            hint={`Load up to ${MAX_ROSTER_BATCH_ROWS.toLocaleString()} students at a time.`}
            value={batchIndex}
            onChange={(event) => {
              setReplaceUnsaved(false);
              setFileBatch(Number(event.currentTarget.value));
            }}
          >
            {Array.from({ length: batchCount }, (_, index) => (
              <option key={index} value={index}>
                {fileBatchLabel(index, rowCount)}
              </option>
            ))}
          </SelectField>
        )}
        {!!comparison?.conflicts && (
          <CheckboxField
            label="Replace my unsaved details with this list"
            hint={`${count(comparison.conflicts, "student")} here ${comparison.conflicts === 1 ? "has" : "have"} unsaved details that differ from this list. They are kept unless you tick this.`}
            checked={replaceUnsaved}
            onChange={(event) => setReplaceUnsaved(event.currentTarget.checked)}
          />
        )}
        {book && mapping && sheet && (
          <details open={adjusting} onToggle={(event) => setAdjusting(event.currentTarget.open)}>
            <summary>Adjust sheet or columns</summary>
            <div className="rg-mapping">
              {book.sheets.length > 1 && (
                <SelectField
                  label="Worksheet"
                  value={mapping.sheetIndex}
                  onChange={(event) => {
                    const index = Number(event.currentTarget.value);
                    setFileBatch(0);
                    adjust(detectRosterColumns(book.sheets[index], index));
                  }}
                >
                  {book.sheets.map((item, index) => (
                    <option key={index} value={index}>
                      {item.name} ({count(item.rows.length, "row")})
                    </option>
                  ))}
                </SelectField>
              )}
              <CheckboxField
                label="The list has a header row"
                checked={mapping.hasHeader}
                onChange={(event) => adjust({ hasHeader: event.currentTarget.checked })}
              />
              {mapping.hasHeader && (
                <SelectField
                  label="Header row"
                  value={mapping.headerRowIndex}
                  onChange={(event) =>
                    adjust({ headerRowIndex: Number(event.currentTarget.value) })
                  }
                >
                  {sheet.rows.slice(0, 20).map((_, index) => (
                    <option key={index} value={index}>
                      {index + 1}
                    </option>
                  ))}
                </SelectField>
              )}
              {columnField("studentIdColumn", "Student ID column")}
              <SelectField
                label="Name format"
                value={mapping.nameMode}
                onChange={(event) =>
                  adjust({ nameMode: event.currentTarget.value === "split" ? "split" : "full" })
                }
              >
                <option value="full">One full name column</option>
                <option value="split">Separate last and first name columns</option>
              </SelectField>
              {nameColumns[mapping.nameMode].map(([key, label]) => columnField(key, label))}
              {extended && detailColumns.map(([key, label]) => columnField(key, label))}
            </div>
          </details>
        )}
        {!!comparison?.preview.length && (
          <PreviewTable
            key={`${mapping?.sheetIndex}:${batchIndex}`}
            rows={comparison.preview}
            extended={extended}
          />
        )}
        {!fromFile && !pasting && (
          <details>
            <summary>Need a template?</summary>
            <CsvImportGuide
              csv={buildRosterCsvTemplate(extended)}
              filename="student-roster-template.csv"
              instructions={`Student ID (${STUDENT_ID_EXAMPLE}) and name are required for new students. ${extended ? "Program and year are" : "The source note is"} optional. Import up to ${MAX_ROSTER_BATCH_ROWS.toLocaleString()} students at a time and ${maxStudents} per term.`}
            />
          </details>
        )}
      </div>
    </Dialog>
  );
}
