import type { ReactNode } from "react";
import { Popover, usePopoverClose } from "../../ui/popover";
import { marker } from "./grid-state";
import type { Row } from "./draft";

const paths = {
  add: "M8 3v10M3 8h10",
  import: "M8 10V2.5M5 5.5l3-3 3 3M2.5 10v3.5h11V10",
  undo: "M5.5 3 2.5 6l3 3M2.5 6h7a4 4 0 0 1 0 8H7",
  redo: "m10.5 3 3 3-3 3M13.5 6h-7a4 4 0 0 0 0 8H9",
  edit: "m10.5 3 2.5 2.5L6 12.5l-3 .5.5-3z",
  archive: "M2.5 3h11v3h-11zM3.5 6v7h9V6M6.5 9h3",
  restore: "M3 3v3.5h3.5M3.3 6.5A5 5 0 1 1 3 9",
  check: "m3 8.5 3 3 7-7",
  sort: "m5 6 3-3 3 3M5 10l3 3 3-3",
  up: "m4 9 4-4 4 4",
  down: "m4 7 4 4 4-4",
} as const;

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="rg-icon"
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
      <path d={paths[name]} />
    </svg>
  );
}

export const count = (total: number, noun: string) =>
  total.toLocaleString() + " " + noun + (total === 1 ? "" : "s");

export const rowIcons: Record<string, keyof typeof paths> = {
  Added: "add",
  Edited: "edit",
  Archived: "archive",
  Restored: "restore",
};

/** Saved archived students have no pending marker, but still need to be told apart. */
export const rowStatus = (row: Row) => marker(row) || (row.original?.archived ? "Archived" : "");

export type MenuAction = { label: string; onSelect: () => void; disabled?: boolean };

function MenuItems({ actions }: { actions: MenuAction[] }) {
  const close = usePopoverClose();
  return (
    <div className="adm-more-actions">
      {actions.map(({ label, onSelect, disabled }) => (
        <button
          key={label}
          type="button"
          className="adm-more-actions__item"
          disabled={disabled}
          onClick={() => {
            onSelect();
            close();
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function MoreMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  return (
    <Popover
      label={label}
      align="end"
      width={240}
      trigger={
        <button type="button" className="adm-btn adm-btn--ghost rg-more" aria-label={label}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">
            <circle cx="3" cy="8" r="1.5" />
            <circle cx="8" cy="8" r="1.5" />
            <circle cx="13" cy="8" r="1.5" />
          </svg>
        </button>
      }
    >
      <MenuItems actions={actions} />
    </Popover>
  );
}

export function Note({
  tone = "info",
  children,
  action,
}: {
  tone?: "info" | "danger";
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rg-note" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      <p>{children}</p>
      {action}
    </div>
  );
}
