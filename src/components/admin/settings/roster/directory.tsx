import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { PageToolbar } from "../../ui/page-toolbar";
import { Button, IconButton } from "../../ui/buttons";
import { SelectField, TextareaField, TextField } from "../../ui/fields";
import { Dialog } from "../../ui/dialogs";
import { FilterMenu, type FilterMenuGroup } from "../../ui/filter-menu";
import { SortMenu } from "../../ui/sort-menu";
import { Popover, usePopoverClose } from "../../ui/popover";
import { EmptyState, StatusChip } from "../../ui/core";
import { delimited, fields, labels, type Field, type Row, type issues } from "./draft";
import {
  combine,
  collator,
  copyRange,
  insertion,
  marker,
  rank,
  rectangle,
  isMatch,
  searchTerms,
  locate,
  remember,
  type StableSelection,
  type Range,
} from "./grid-state";
import { Grid, type Jump } from "./grid";
import { Phone } from "./phone";
import { count, Icon, MoreMenu, Note } from "./parts";

function useMedia(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener?.("change", notify);
      return () => list?.removeEventListener?.("change", notify);
    },
    () => !!window.matchMedia?.(query)?.matches,
    () => false,
  );
}
const defaults = { query: "", program: "", year: "", view: "active" };
type Sort = { field: Field; descending: boolean; order: Map<string, number> };
function filteredRows(
  rows: Row[],
  filters: typeof defaults,
  order?: Map<string, number>,
  baseline?: Map<string, Row>,
) {
  const terms = searchTerms(filters.query);
  const result = rows.filter((current) => {
    if (filters.view === "changes" && !marker(current)) return false;
    if (filters.view === "active" && current.archived) return false;
    if (filters.view === "archived" && !current.archived) return false;
    // Keep a cell in place as its text is edited, never across a roster refresh.
    const before = baseline?.get(current.id);
    const row = before && before.revision === current.revision ? before : current;
    return (
      (!filters.program || filters.program === row.program) &&
      (!filters.year || filters.year === row.year) &&
      isMatch(terms, row.name, row.studentId)
    );
  });
  if (order) result.sort((left, right) => (order.get(left.id) ?? -1) - (order.get(right.id) ?? -1));
  return result;
}
type Bulk = "year" | "program";
const directions: Record<Field, [string, string]> = {
  studentId: ["low to high", "high to low"],
  name: ["A to Z", "Z to A"],
  program: ["A to Z", "Z to A"],
  year: ["low to high", "high to low"],
};
const first = (value: string | string[]) => (Array.isArray(value) ? value[0] : value);

function EditDetails({
  options,
  onApply,
}: {
  options: Record<Bulk, string[]>;
  onApply: (field: Bulk, value: string) => boolean;
}) {
  const close = usePopoverClose();
  const suggestions = useId();
  const [field, setField] = useState<Bulk>("year");
  const [value, setValue] = useState("");
  const submit = () => {
    if (value.trim() && onApply(field, value)) close();
  };
  return (
    <div className="rg-set">
      <SelectField
        label="Set"
        value={field}
        onChange={(event) => {
          setField(event.currentTarget.value as Bulk);
          setValue("");
        }}
      >
        <option value="year">Year</option>
        <option value="program">Program</option>
      </SelectField>
      <TextField
        label={"New " + field}
        value={value}
        list={suggestions}
        autoComplete="off"
        onChange={(event) => setValue(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
        }}
      />
      <datalist id={suggestions}>
        {options[field].map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
      <Button variant="primary" disabled={!value.trim()} onClick={submit}>
        Apply
      </Button>
    </div>
  );
}

export function Directory({
  saved,
  changes,
  extended,
  locked,
  uncertain,
  refreshRequired,
  apply,
  createRow,
  undo,
  dirty,
  problems,
  history,
  review,
  discard,
  message,
  term,
  onImport,
  onRefresh,
}: {
  saved: Row[];
  changes: Row[];
  extended: boolean;
  locked: boolean;
  uncertain: boolean;
  refreshRequired: boolean;
  apply: (updates: Row[]) => boolean;
  createRow: () => Row;
  undo: (redo: boolean) => void;
  dirty: (value: boolean) => void;
  problems: ReturnType<typeof issues>;
  history: { undo: boolean; redo: boolean };
  review: ReactNode;
  discard: (ids: Set<string>) => void;
  message: string;
  term: string;
  onImport: () => void;
  onRefresh: () => void;
}) {
  const narrow = useMedia("(max-width: 767px), (pointer: coarse)");
  const small = useMedia("(max-width: 639px)");
  const [editingOnPhone, setEditingOnPhone] = useState<boolean | null>(null);
  const phone = editingOnPhone ?? narrow;
  function trackEditor(active: boolean) {
    setEditingOnPhone(active ? phone : null);
    // A finished "Add student" must not reopen when the layout switches.
    if (!active) setJump((previous) => (previous?.row ? null : previous));
    dirty(active);
  }
  function applyVisible(updates: Row[]) {
    if (!apply(updates)) return false;
    const currentIds = new Set(changes.map((row) => row.id));
    if (updates.some((row) => !row.original && !currentIds.has(row.id))) setFilters(defaults);
    return true;
  }
  const [filters, setFilters] = useState(defaults);
  const [generation, setGeneration] = useState(0);
  const [sortBy, setSort] = useState<Sort>();
  const [requestedSelection, setSelection] = useState<StableSelection | null>(null);
  const [baseline, freeze] = useState(new Map<string, Row>());
  const [checked, setChecked] = useState(new Set<string>());
  const [jump, setJump] = useState<Jump | null>(null);
  const [notice, notify] = useState("");
  const [manualCopy, setManualCopy] = useState<{ text: string; rows: Row[] } | null>(null);
  const all = useMemo(() => combine(saved, changes), [saved, changes]);
  const visible = useMemo(
    () => filteredRows(all, filters, sortBy?.order, baseline),
    [all, filters, sortBy, baseline],
  );
  // Grid ranks can reflect unsaved edits. Rank the saved snapshot independently.
  const savedOrder = useMemo(
    () => sortBy && rank(saved, sortBy.field, sortBy.descending),
    [saved, sortBy],
  );
  const savedView = useMemo(
    () => filteredRows(saved, filters, savedOrder),
    [saved, filters, savedOrder],
  );
  const copyAttempt = useRef(0);
  useLayoutEffect(() => {
    // A late permission response must not reopen a cleared or replaced selection.
    copyAttempt.current++;
  }, [phone, checked, requestedSelection, visible, uncertain, refreshRequired]);
  const rows = useMemo(() => (locked ? visible : [insertion, ...visible]), [visible, locked]);
  const selection = locate(rows, requestedSelection);
  function select(range: Range) {
    setSelection(remember(rows, range));
    notify("");
  }
  const { top, bottom, left, right } = rectangle(selection);
  const picked = phone
    ? visible.filter((row) => checked.has(row.id))
    : requestedSelection
      ? rows.slice(top, bottom + 1).filter((row) => row !== insertion)
      : [];
  const options = useMemo(() => {
    const values = (field: Field) =>
      [
        ...new Set(
          [...all.map((row) => row[field]), filters[field as "program" | "year"]].filter(Boolean),
        ),
      ].sort(collator.compare);
    return { program: values("program"), year: values("year") };
  }, [all, filters]);
  const columns = extended ? fields : fields.slice(0, 2);
  function reset() {
    setSelection(null);
    freeze(new Map(all.map((row) => [row.id, row])));
    setChecked(new Set());
    setJump(null);
    setGeneration((previous) => previous + 1);
    notify("");
  }
  function filter(patch: Partial<typeof defaults>) {
    reset();
    setFilters({ ...filters, ...patch });
  }
  function sort(field: Field, descending = sortBy?.field === field && !sortBy.descending) {
    setSort({ field, descending, order: rank(all, field, descending) });
    reset();
  }
  function sortTo(value: string) {
    const [field, direction] = value.split(":");
    if (field) sort(field as Field, direction === "desc");
    else {
      setSort(undefined);
      reset();
    }
  }
  function add() {
    const row = phone ? createRow() : insertion;
    if (!phone) trackEditor(true);
    setJump({ id: row.id, field: "studentId", row });
  }
  function nextProblem() {
    const targets = [...problems].flatMap(([id, reasons]) =>
      columns.filter((field) => reasons[field]).map((field) => ({ id, field })),
    );
    const current = targets.findIndex((item) => item.id === jump?.id && item.field === jump.field);
    filter({ ...defaults, view: "changes" });
    setJump(targets[(current + 1) % targets.length]);
  }
  function selectAll() {
    if (phone) setChecked(new Set(visible.map((row) => row.id)));
    else
      select({
        anchor: { row: locked ? 0 : 1, column: 0 },
        end: { row: rows.length - 1, column: columns.length - 1 },
      });
  }
  function download(source: "draft" | "saved" | "selected", records: Row[]) {
    const kind = uncertain
      ? source === "saved"
        ? "unverified-snapshot"
        : "unverified-" + source
      : source;
    const includeStatus = extended && (filters.view === "all" || filters.view === "changes");
    const link = document.createElement("a");
    link.download = `student-roster-${kind}-${filters.view}.csv`;
    link.href = URL.createObjectURL(
      new Blob(["\ufeff", delimited(records, ",", extended, includeStatus)], {
        type: "text/csv;charset=utf-8",
      }),
    );
    link.click();
    URL.revokeObjectURL(link.href);
  }
  async function copy() {
    const attempt = ++copyAttempt.current;
    const range = {
      anchor: { row: 0, column: phone ? 0 : left },
      end: { row: picked.length - 1, column: phone ? columns.length - 1 : right },
    };
    const text = copyRange(picked, range);
    try {
      await navigator.clipboard.writeText(text);
      if (attempt !== copyAttempt.current) return;
      notify("Copied " + count(picked.length, "row") + ".");
    } catch {
      if (attempt !== copyAttempt.current) return;
      if (phone) {
        notify("");
        setManualCopy({ text, rows: picked });
      } else notify("Clipboard unavailable. Use Ctrl or ⌘ + C in the grid.");
    }
  }
  function empty() {
    if (!all.length)
      return (
        <EmptyState
          embedded
          variant="true-empty"
          title="No students yet"
          description={
            locked ? undefined : "Add them one at a time, or import a list from Excel or CSV."
          }
        >
          {!locked && <Button onClick={onImport}>Import a list</Button>}
        </EmptyState>
      );
    const unsaved = filters.view === "changes" && !changes.length;
    return (
      <EmptyState
        embedded
        variant="no-matches"
        title={unsaved ? "No unsaved changes" : "No students match"}
        description={unsaved ? undefined : "Try another name or ID, or clear the filters."}
      >
        <Button onClick={() => filter({ ...defaults, view: "all" })}>Show all students</Button>
      </EmptyState>
    );
  }
  const status = notice || message;
  const archived = picked.every((row) => row.archived);
  const archive = () => apply(picked.map((row) => ({ ...row, archived: !archived })));
  const canArchive = !locked && extended && picked.every((row) => row.original);
  const archiveLabel = archived ? "Restore" : "Archive";
  const sortOptions = [
    { value: "", label: "Roster order" },
    ...columns.flatMap((field) =>
      (["asc", "desc"] as const).map((direction, index) => ({
        value: field + ":" + direction,
        label: labels[field] + ", " + directions[field][index],
      })),
    ),
  ];
  const sortValue = sortBy ? sortBy.field + ":" + (sortBy.descending ? "desc" : "asc") : "";
  const views = [
    { value: "active", label: "Active" },
    { value: "changes", label: "Unsaved changes" },
    ...(extended ? [{ value: "archived", label: "Archived" }] : []),
    { value: "all", label: "All students" },
  ];
  const groups: FilterMenuGroup[] = [
    {
      id: "roster-show",
      label: "Show",
      type: "radio",
      options: views,
      value: filters.view,
      defaultValue: defaults.view,
      onChange: (view) => filter({ view: first(view) }),
    },
    ...(extended
      ? (["program", "year"] as const).map((field): FilterMenuGroup => ({
          id: "roster-" + field,
          label: labels[field],
          type: "radio",
          options: [
            { value: "", label: field === "program" ? "All programs" : "All years" },
            ...options[field].map((option) => ({ value: option, label: option })),
          ],
          value: filters[field],
          defaultValue: "",
          onChange: (value) => filter({ [field]: first(value) }),
        }))
      : []),
  ];
  const activeFilters = [
    ...(filters.view === defaults.view
      ? []
      : [
          {
            key: "view",
            label: "Show: " + views.find((view) => view.value === filters.view)?.label,
            onRemove: () => filter({ view: defaults.view }),
          },
        ]),
    ...(["program", "year"] as const)
      .filter((field) => filters[field])
      .map((field) => ({
        key: field,
        label: labels[field] + ": " + filters[field],
        onRemove: () => filter({ [field]: "" }),
      })),
  ];
  const nextProblemButton = !locked && problems.size > 0 && (
    <Button size="sm" className="rg-problems" onClick={nextProblem}>
      Next problem ({problems.size.toLocaleString()})
    </Button>
  );
  return (
    <div className="rg-directory">
      <PageToolbar
        label="Student roster tools"
        resultCount={visible.length}
        search={{
          label: "Search students",
          placeholder: "Find a name or ID",
          value: filters.query,
          onChange: (query) => filter({ query }),
          debounceMs: 0,
        }}
        filter={
          <FilterMenu
            groups={
              phone
                ? [
                    ...groups,
                    {
                      id: "roster-sort",
                      label: "Sort by",
                      type: "radio",
                      options: sortOptions,
                      value: sortValue,
                      defaultValue: "",
                      onChange: (value) => sortTo(first(value)),
                    },
                  ]
                : groups
            }
            activeCount={activeFilters.length}
            onClear={() => {
              if (phone) setSort(undefined);
              filter({ ...defaults, query: filters.query });
            }}
          />
        }
        sort={!phone && <SortMenu options={sortOptions} value={sortValue} onChange={sortTo} />}
        secondary={
          <MoreMenu
            label="More actions"
            actions={[
              ...(small && !locked ? [{ label: "Import list", onSelect: onImport }] : []),
              { label: "Select all", onSelect: selectAll, disabled: !visible.length },
              ...(filters.view !== "changes"
                ? [
                    {
                      label: uncertain ? "Download unverified snapshot CSV" : "Download saved CSV",
                      onSelect: () => download("saved", savedView),
                      disabled: refreshRequired || !savedView.length,
                    },
                  ]
                : []),
              ...(changes.length
                ? [
                    {
                      label: uncertain ? "Download unverified draft CSV" : "Download draft CSV",
                      onSelect: () => download("draft", visible),
                      disabled: refreshRequired || !visible.length,
                    },
                  ]
                : []),
              { label: "Refresh list", onSelect: onRefresh },
            ]}
          />
        }
        primary={
          !locked && (
            <>
              {!small && (
                <Button icon={<Icon name="import" />} onClick={onImport}>
                  Import list
                </Button>
              )}
              <Button
                variant={review ? "secondary" : "primary"}
                icon={<Icon name="add" />}
                onClick={add}
              >
                Add student
              </Button>
            </>
          )
        }
        activeFilters={activeFilters}
        onClearAll={() => filter(defaults)}
      />
      {(uncertain || refreshRequired) && (
        <Note>
          This snapshot may be out of date.{" "}
          {refreshRequired
            ? "Refresh the list before downloading."
            : "Downloads may be missing changes from the latest save."}
        </Note>
      )}
      {phone && status && <Note>{status}</Note>}
      {manualCopy && (
        <Dialog
          open
          title="Clipboard unavailable"
          description={
            refreshRequired
              ? "These rows may be out of date. Refresh the list before downloading."
              : uncertain
                ? "This selection may be out of date. Select the text to copy it or download the rows."
                : "Select the text to copy it, or download the selected rows."
          }
          onOpenChange={() => setManualCopy(null)}
          footer={
            <>
              <Button
                disabled={refreshRequired}
                onClick={() => download("selected", manualCopy.rows)}
              >
                {uncertain ? "Download unverified selection CSV" : "Download selected CSV"}
              </Button>
              <Button variant="primary" onClick={() => setManualCopy(null)}>
                Done
              </Button>
            </>
          }
        >
          <TextareaField
            label="Selected students"
            readOnly
            rows={5}
            value={manualCopy.text}
            onFocus={(event) => event.currentTarget.select()}
          />
        </Dialog>
      )}
      <section
        className="adm-surface rg-card"
        aria-label="Students"
        data-layout={phone ? "list" : "grid"}
      >
        <div className="rg-bar">
          <p className="rg-count">
            {picked.length > 0 ? (
              <>
                <strong>{picked.length.toLocaleString()} selected</strong>
                <span>of {count(visible.length, "student")}</span>
              </>
            ) : (
              <>
                <strong>{count(visible.length, "student")}</strong>
                <span>{term}</span>
              </>
            )}
          </p>
          {!locked && !(phone && picked.length > 0) && (
            <div className="rg-history">
              <IconButton
                label="Undo"
                variant="ghost"
                disabled={!history.undo}
                onClick={() => undo(false)}
                icon={<Icon name="undo" />}
              />
              <IconButton
                label="Redo"
                variant="ghost"
                disabled={!history.redo}
                onClick={() => undo(true)}
                icon={<Icon name="redo" />}
              />
            </div>
          )}
          {picked.length > 0 && (
            <div className="rg-picked" role="group" aria-label="Selected students">
              {!locked && extended && (
                <Popover
                  label="Edit details"
                  width={280}
                  trigger={
                    <button type="button" className="adm-btn adm-btn--secondary">
                      Edit details
                    </button>
                  }
                >
                  <EditDetails
                    options={options}
                    onApply={(field, value) =>
                      apply(picked.map((row) => ({ ...row, [field]: value })))
                    }
                  />
                </Popover>
              )}
              {canArchive && !phone && <Button onClick={archive}>{archiveLabel}</Button>}
              <MoreMenu
                label="More for selected students"
                actions={[
                  ...(canArchive && phone ? [{ label: archiveLabel, onSelect: archive }] : []),
                  { label: "Copy", onSelect: () => void copy() },
                  ...(!locked && picked.some((row) => marker(row))
                    ? [
                        {
                          label: "Discard selected changes",
                          onSelect: () => {
                            discard(new Set(picked.map((row) => row.id)));
                            reset();
                          },
                        },
                      ]
                    : []),
                  {
                    label: "Clear selection",
                    onSelect: () => {
                      setSelection(null);
                      setChecked(new Set());
                    },
                  },
                ]}
              />
            </div>
          )}
          <div className="rg-save">
            {locked ? (
              <StatusChip tone="default">Read only</StatusChip>
            ) : (
              !phone &&
              (review || (
                <span className="rg-saved">
                  <Icon name="check" />
                  No unsaved changes
                </span>
              ))
            )}
          </div>
        </div>
        {phone && nextProblemButton && <div className="rg-issues">{nextProblemButton}</div>}
        {phone ? (
          <Phone
            key={generation}
            rows={visible}
            {...{ extended, locked, createRow, problems, jump }}
            apply={applyVisible}
            dirty={trackEditor}
            selected={checked}
            pick={(id) => {
              const next = new Set(checked);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              setChecked(next);
            }}
          />
        ) : (
          <Grid
            directory={all}
            key={generation}
            {...{
              rows,
              extended,
              locked,
              createRow,
              apply: applyVisible,
              dirty: trackEditor,
              problems,
              jump,
              sortBy,
              sort,
              selection,
              select,
              notify,
              undo,
              status,
            }}
            idle={!requestedSelection}
            problemAction={nextProblemButton}
            empty={visible.length ? null : empty()}
          />
        )}
        {phone && !visible.length && empty()}
      </section>
      {phone && review && (
        <div className="rg-savebar">
          <span>Not saved yet</span>
          {review}
        </div>
      )}
    </div>
  );
}
