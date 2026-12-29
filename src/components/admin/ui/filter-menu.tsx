"use client";

import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { HelpTip } from "../help/help-tip";
import { Dialog } from "./dialogs";
import { Popover, usePopoverClose } from "./popover";

export type FilterMenuOption = { value: string; label: string; count?: number };

export type FilterMenuGroup =
  | {
      id: string;
      label: string;
      type: "radio" | "checkbox";
      options: readonly FilterMenuOption[];
      value: string | readonly string[];
      defaultValue?: string | readonly string[];
      onChange: (value: string | string[]) => void;
      helpId?: string;
    }
  | {
      id: string;
      label: string;
      type: "date";
      /** Dates with meetings/items, in YYYY-MM-DD form. */
      daysWithItems?: string[];
      value: string | null;
      defaultValue?: string | null;
      onChange: (value: string | null) => void;
      helpId?: string;
    };

export type FilterMenuProps = {
  groups: readonly FilterMenuGroup[];
  /** Explicit count override. When omitted, counts groups differing from defaults. */
  activeCount?: number;
  onClear: () => void;
  dataTour?: string;
  /** HelpTip registry id rendered in the popover/dialog header (never a loose toolbar icon). */
  helpId?: string;
};

function isChoice(
  group: FilterMenuGroup,
): group is Extract<FilterMenuGroup, { type: "radio" | "checkbox" }> {
  return group.type === "radio" || group.type === "checkbox";
}

function isChecked(group: Extract<FilterMenuGroup, { type: "radio" | "checkbox" }>, value: string) {
  return Array.isArray(group.value) ? group.value.includes(value) : group.value === value;
}

function toggleValue(
  group: Extract<FilterMenuGroup, { type: "radio" | "checkbox" }>,
  value: string,
): string | string[] {
  if (group.type === "radio") return value;
  const current = Array.isArray(group.value) ? group.value : [];
  return current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
}

function sameValue(
  a: string | readonly string[] | null | undefined,
  b: string | readonly string[] | null | undefined,
) {
  if (Array.isArray(a) || Array.isArray(b)) {
    const listA = Array.isArray(a) ? [...a].sort() : a === undefined ? undefined : [a];
    const listB = Array.isArray(b) ? [...b].sort() : b === undefined ? undefined : [b];
    return JSON.stringify(listA) === JSON.stringify(listB);
  }
  return (a ?? null) === (b ?? null);
}

/** Groups whose selection differs from their default. One token per group. */
export function nonDefaultGroups(groups: readonly FilterMenuGroup[]): FilterMenuGroup[] {
  return groups.filter((group) => {
    if (isChoice(group))
      return !sameValue(group.value, group.defaultValue ?? (group.type === "radio" ? "" : []));
    return !sameValue(group.value, group.defaultValue ?? null);
  });
}

export function groupActiveCount(groups: readonly FilterMenuGroup[]): number {
  return nonDefaultGroups(groups).length;
}

export function groupTokenLabel(group: FilterMenuGroup): string {
  if (isChoice(group)) {
    const selected = group.options.filter((option) => isChecked(group, option.value));
    const names = selected.map((option) => option.label).join(", ");
    return `${group.label}: ${names || "None"}`;
  }
  return `${group.label}: ${group.value ?? "Any date"}`;
}

export function resetGroup(group: FilterMenuGroup): void {
  if (isChoice(group)) {
    group.onChange((group.defaultValue ?? (group.type === "radio" ? "" : [])) as string | string[]);
  } else {
    group.onChange(group.defaultValue ?? null);
  }
}

function useIsPhone(onBreakpointChange?: () => void): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia("(max-width: 767px)");
      const onChange = () => {
        onBreakpointChange?.();
        notify();
      };
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false,
  );
}

function ChoiceRows({
  group,
}: {
  group: Extract<FilterMenuGroup, { type: "radio" | "checkbox" }>;
}) {
  return (
    <>
      {group.options.map((option) => {
        const checked = isChecked(group, option.value);
        const inputType = group.type === "radio" ? "radio" : "checkbox";
        return (
          <label key={option.value} className="adm-filter-menu__row">
            <input
              type={inputType}
              className="adm-filter-menu__control"
              name={group.type === "radio" ? `filter-${group.id}` : undefined}
              checked={checked}
              onChange={() => group.onChange(toggleValue(group, option.value))}
            />
            <span className="adm-filter-menu__label">{option.label}</span>
            {option.count !== undefined ? (
              <span className="adm-filter-menu__count">{option.count}</span>
            ) : null}
          </label>
        );
      })}
    </>
  );
}

function monthGrid(
  year: number,
  month: number,
): Array<{ day: number; value: string; outside: boolean }> {
  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const prevDays = new Date(year, month, 0).getDate();
  const iso = (y: number, m: number, d: number) =>
    `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const cells: Array<{ day: number; value: string; outside: boolean }> = [];
  for (let i = first - 1; i >= 0; i--)
    cells.push({
      day: prevDays - i,
      value: iso(month === 0 ? year - 1 : year, (month + 11) % 12, prevDays - i),
      outside: true,
    });
  for (let day = 1; day <= days; day++)
    cells.push({ day, value: iso(year, month, day), outside: false });
  const nextMonth = (month + 1) % 12;
  const nextYear = month === 11 ? year + 1 : year;
  for (let day = 1; cells.length % 7 !== 0; day++)
    cells.push({ day, value: iso(nextYear, nextMonth, day), outside: true });
  return cells;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dateValue = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

function shiftMonth(date: Date, delta: number) {
  const next = new Date(date.getFullYear(), date.getMonth() + delta, 1);
  next.setDate(
    Math.min(date.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()),
  );
  return next;
}

function DateGroup({
  group,
  phone,
}: {
  group: Extract<FilterMenuGroup, { type: "date" }>;
  phone: boolean;
}) {
  const selected = group.value ? new Date(`${group.value}T00:00:00`) : new Date();
  const [viewYear, setViewYear] = useState(selected.getFullYear());
  const [viewMonth, setViewMonth] = useState(selected.getMonth());
  const [focusedValue, setFocusedValue] = useState(() => dateValue(selected));
  const gridRef = useRef<HTMLDivElement>(null);
  const focusAfterMove = useRef(false);
  const monthName = new Date(viewYear, viewMonth, 1).toLocaleString("en", { month: "long" });
  const cells = monthGrid(viewYear, viewMonth);
  const now = new Date();
  const todayValue = dateValue(now);
  const daysWithItems = new Set(group.daysWithItems ?? []);

  useLayoutEffect(() => {
    if (!focusAfterMove.current) return;
    focusAfterMove.current = false;
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`button[data-date="${focusedValue}"]`)
      ?.focus();
  }, [focusedValue, viewYear, viewMonth]);

  if (phone) {
    return (
      <label className="adm-filter-menu__native">
        <span className="adm-filter-menu__label">{group.label}</span>
        <input
          type="date"
          className="adm-filter-date__input"
          value={group.value ?? ""}
          onChange={(event) => group.onChange(event.target.value || null)}
        />
      </label>
    );
  }

  const moveMonth = (delta: number) => {
    const next = shiftMonth(new Date(`${focusedValue}T00:00:00`), delta);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
    setFocusedValue(dateValue(next));
  };

  const onGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const date = new Date(`${focusedValue}T00:00:00`);
    let next = new Date(date);
    switch (event.key) {
      case "ArrowLeft":
        next.setDate(date.getDate() - 1);
        break;
      case "ArrowRight":
        next.setDate(date.getDate() + 1);
        break;
      case "ArrowUp":
        next.setDate(date.getDate() - 7);
        break;
      case "ArrowDown":
        next.setDate(date.getDate() + 7);
        break;
      case "Home":
        next.setDate(date.getDate() - date.getDay());
        break;
      case "End":
        next.setDate(date.getDate() + 6 - date.getDay());
        break;
      case "PageUp":
        next = shiftMonth(date, -1);
        break;
      case "PageDown":
        next = shiftMonth(date, 1);
        break;
      default:
        return; // Native button Enter/Space select through onClick.
    }
    event.preventDefault();
    if (dateValue(next) === focusedValue) return;
    focusAfterMove.current = true;
    setFocusedValue(dateValue(next));
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <div className="adm-filter-date">
      <div className="adm-filter-date__nav">
        <button
          type="button"
          className="adm-filter-date__nav-btn"
          aria-label="Previous month"
          onClick={() => moveMonth(-1)}
        >
          <span aria-hidden="true">‹</span>
        </button>
        <span aria-live="polite" className="adm-filter-date__title">
          {monthName} {viewYear}
        </span>
        <button
          type="button"
          className="adm-filter-date__nav-btn"
          aria-label="Next month"
          onClick={() => moveMonth(1)}
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>
      <div
        className="adm-filter-date__grid"
        ref={gridRef}
        role="grid"
        aria-label={`${group.label}, ${monthName} ${viewYear}`}
        onKeyDown={onGridKeyDown}
      >
        <div className="adm-filter-date__head" role="row">
          {WEEKDAYS.map((day) => (
            <span
              key={day}
              className="adm-filter-date__weekday"
              role="columnheader"
              aria-label={day}
            >
              <abbr title={day}>{day[0]}</abbr>
            </span>
          ))}
        </div>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <div key={cells[week * 7].value} className="adm-filter-date__week" role="row">
            {cells.slice(week * 7, week * 7 + 7).map((cell) => (
              <span
                key={cell.value}
                className="adm-filter-date__cell"
                role="gridcell"
                aria-selected={group.value === cell.value}
              >
                <button
                  type="button"
                  className="adm-filter-date__day"
                  data-date={cell.value}
                  tabIndex={!cell.outside && cell.value === focusedValue ? 0 : -1}
                  data-today={cell.value === todayValue || undefined}
                  data-outside={cell.outside || undefined}
                  disabled={cell.outside}
                  aria-label={`${new Date(`${cell.value}T00:00:00`).toLocaleDateString("en-GB", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}${daysWithItems.has(cell.value) ? ", has meetings" : ""}`}
                  aria-pressed={group.value === cell.value}
                  onClick={() => group.onChange(cell.value)}
                  onFocus={() => setFocusedValue(cell.value)}
                >
                  {cell.day}
                </button>
                {daysWithItems.has(cell.value) ? (
                  <span className="adm-filter-date__dot" aria-hidden="true" />
                ) : null}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="adm-filter-date__clear-row">
        <button
          type="button"
          className="adm-filter-date__clear"
          onClick={() => group.onChange(null)}
        >
          Clear date
        </button>
      </div>
    </div>
  );
}

function FilterPanel({
  groups,
  onClear,
  onClose,
  helpId,
  showTitle = true,
}: {
  groups: readonly FilterMenuGroup[];
  onClear: () => void;
  onClose?: () => void;
  helpId?: string;
  showTitle?: boolean;
}) {
  const popoverClose = usePopoverClose();
  const close = onClose ?? popoverClose;
  const isPhone = useIsPhone();
  const labelled = useId();
  return (
    <div
      className="adm-filter-menu"
      role="group"
      aria-labelledby={showTitle ? labelled : undefined}
      aria-label={showTitle ? undefined : "Filter options"}
    >
      {showTitle ? (
        <div id={labelled} className="adm-filter-menu__title">
          <span>Filter options</span>
          {helpId ? <HelpTip id={helpId} /> : null}
        </div>
      ) : null}
      <div className="adm-filter-menu__options">
        {groups.map((group) => (
          <fieldset key={group.id} className="adm-filter-menu__group">
            <legend className="adm-filter-menu__heading">
              {group.label}
              {group.helpId ? <HelpTip id={group.helpId} /> : null}
            </legend>
            {isChoice(group) ? (
              <ChoiceRows group={group} />
            ) : (
              <DateGroup group={group} phone={isPhone} />
            )}
          </fieldset>
        ))}
      </div>
      <div className="adm-filter-menu__footer">
        <button type="button" className="adm-btn adm-btn--ghost" onClick={onClear}>
          Reset
        </button>
        <button type="button" className="adm-btn adm-btn--secondary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}

export function FilterMenu({ groups, activeCount, onClear, dataTour, helpId }: FilterMenuProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  // A dialog opened on a phone must not survive a desktop breakpoint and
  // reopen when the viewport returns to a phone. The desktop popover owns its
  // own open state, so only the phone dialog needs explicit cleanup.
  const closePhoneDialog = useCallback(() => setDialogOpen(false), []);
  const isPhone = useIsPhone(closePhoneDialog);
  const count = activeCount ?? groupActiveCount(groups);

  const trigger = (
    <button
      type="button"
      className="adm-btn adm-btn--secondary adm-filter-button"
      disabled={!mounted}
      aria-haspopup="dialog"
      aria-label={count > 0 ? `Filter, ${count} filter${count === 1 ? "" : "s"} active` : "Filter"}
      {...(dataTour ? { "data-tour": dataTour } : {})}
      onClick={isPhone && mounted ? () => setDialogOpen(true) : undefined}
    >
      <svg
        viewBox="0 0 16 16"
        width="16"
        height="16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <path d="M2 3h12M4 8h8M6 13h4" />
      </svg>
      <span className="adm-filter-button__label">Filter</span>
      {count > 0 ? (
        <span className="adm-filter-badge" aria-hidden="true">
          {count}
        </span>
      ) : null}
    </button>
  );

  if (isPhone && mounted) {
    const closeDialog = () => setDialogOpen(false);
    return (
      <>
        {trigger}
        <Dialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title="Filter"
          size="sm"
          help={helpId}
        >
          <FilterPanel groups={groups} onClear={onClear} onClose={closeDialog} showTitle={false} />
        </Dialog>
      </>
    );
  }

  return (
    <Popover label="Filter options" trigger={trigger}>
      <FilterPanel groups={groups} onClear={onClear} helpId={helpId} />
    </Popover>
  );
}

export { usePopoverClose as useFilterPanelClose };
export type { FilterMenuGroup as FilterGroup };
