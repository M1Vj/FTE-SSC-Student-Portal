"use client";

import { useId, useRef } from "react";
import { HelpTip } from "../help/help-tip";
import { Popover, usePopoverClose } from "./popover";

export type SortMenuOption = { value: string; label: string };

export type SortMenuProps = {
  label?: string;
  options: readonly SortMenuOption[];
  value: string;
  onChange: (value: string) => void;
  /** Narrow rendering: the trigger reads "Sort"; the selection stays in the accessible description. */
  compact?: boolean;
  /** HelpTip registry id rendered in the popover header (never a loose toolbar icon). */
  helpId?: string;
};

function SortMenuPanel({
  options,
  value,
  onChange,
  helpId,
}: {
  options: readonly SortMenuOption[];
  value: string;
  onChange: (value: string) => void;
  helpId?: string;
}) {
  const close = usePopoverClose();
  const listRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  function moveFocus(current: number, delta: number) {
    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']") ?? [],
    );
    const next = items[(current + delta + items.length) % items.length];
    next?.focus();
  }

  return (
    <>
      {helpId ? (
        <div className="adm-sort-menu__head">
          <span className="adm-sort-menu__title" id={titleId}>
            Sort options
          </span>
          <HelpTip id={helpId} />
        </div>
      ) : null}
      <div
        className="adm-sort-menu"
        role="menu"
        aria-label={helpId ? undefined : "Sort options"}
        aria-labelledby={helpId ? titleId : undefined}
        ref={listRef}
      >
        {options.map((option, index) => (
          <button
            key={option.value}
            type="button"
            role="menuitemradio"
            aria-checked={value === option.value}
            className="adm-sort-menu__option"
            tabIndex={
              value === option.value || (index === 0 && !options.some((o) => o.value === value))
                ? 0
                : -1
            }
            onClick={() => {
              onChange(option.value);
              close();
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                moveFocus(index, 1);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                moveFocus(index, -1);
              } else if (event.key === "Home") {
                event.preventDefault();
                moveFocus(1, -1);
              } else if (event.key === "End") {
                event.preventDefault();
                moveFocus(-2, 1);
              }
            }}
          >
            <span>{option.label}</span>
            {value === option.value ? <span aria-hidden="true">✓</span> : null}
          </button>
        ))}
      </div>
    </>
  );
}

export function SortMenu({
  label = "Sort",
  options,
  value,
  onChange,
  compact = false,
  helpId,
}: SortMenuProps) {
  const active = options.find((option) => option.value === value);
  return (
    <Popover
      align="end"
      role="menu"
      panelRole="none"
      label="Sort options"
      trigger={
        <button
          type="button"
          className="adm-btn adm-btn--secondary adm-sort-button"
          aria-haspopup="menu"
          aria-label={
            active
              ? compact
                ? `${label}, current: ${active.label}`
                : `${label}: ${active.label}`
              : label
          }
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
            strokeLinejoin="round"
          >
            <path d="M5 3v10M5 13l-2.5-3M5 13l2.5-3M11 13V3M11 3L8.5 6M11 3l2.5 3" />
          </svg>
          <span className="adm-sort-button__label" data-compact-label={compact ? "short" : "full"}>
            <span className="adm-sort-button__full">{`${label}: ${active?.label ?? ""}`}</span>
            <span className="adm-sort-button__short">{active?.label ?? label}</span>
          </span>
        </button>
      }
    >
      <SortMenuPanel options={options} value={value} onChange={onChange} helpId={helpId} />
    </Popover>
  );
}
