"use client";

import { useId, type ReactNode } from "react";
import { GuardedLink } from "./guarded-link";
import { EmptyState } from "./core";
import { LoadError, LoadingRegion } from "./states";
import { activateTableRow } from "./row-activation";

export type ScrollTableColumn<Row> = {
  key: string;
  header: ReactNode;
  align?: "start" | "end";
  width?: string;
  render: (row: Row) => ReactNode;
};

export type ScrollTableProps<Row> = {
  caption: string;
  columns: readonly ScrollTableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  onRowOpen?: (row: Row) => void;
  /** Alias for onRowOpen (v3 kit naming); either prop opens the row. */
  onRowClick?: (row: Row) => void;
  rowHref?: (row: Row) => string;
  /** Optional callback fired when a rowHref link navigation is accepted. */
  onRowNavigate?: (row: Row, href: string) => void;
  rowLabel: (row: Row) => string;
  mobile: {
    primary: (row: Row) => ReactNode;
    meta: (row: Row) => ReactNode;
    trailing?: (row: Row) => ReactNode;
  };
  /** Rendered once, embedded, inside the stable list region (no nested EmptyState boxes). */
  emptyState: ReactNode;
  /** "single" (one line, 48px min) or "meta" (primary + meta line, 64px min). */
  rowDensity?: "single" | "meta";
  /** True when a row hosts 40/44px controls (uses 8px vertical cell padding). */
  hasControls?: boolean;
  /** "dialog" disables the inner desktop scroller (the dialog body scrolls instead). */
  scrollMode?: "page" | "dialog";
  loading?: boolean;
  loadingLabel?: string;
  loadError?: string | null;
  onRetry?: () => void;
  tourTarget?: string;
};

export function ScrollTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  onRowOpen,
  onRowClick,
  rowHref,
  onRowNavigate,
  rowLabel,
  mobile,
  emptyState,
  rowDensity = "meta",
  hasControls = false,
  scrollMode = "page",
  loading = false,
  loadingLabel,
  loadError = null,
  onRetry,
  tourTarget,
}: ScrollTableProps<Row>) {
  const listId = useId();
  const openRow = onRowClick ?? onRowOpen;
  const rowLinkProps = (row: Row, href: string) => ({
    href,
    ...(onRowNavigate ? { onNavigationAccepted: () => onRowNavigate(row, href) } : undefined),
  });
  const densityClass = `adm-scroll-table--density-${rowDensity}${hasControls ? " adm-scroll-table--has-controls" : ""}${
    scrollMode === "dialog" ? " adm-scroll-table--in-dialog" : ""
  }`;

  if (loading) {
    return (
      <div
        className={`adm-scroll-table adm-scroll-table--state ${densityClass}`}
        role="region"
        aria-label={`${caption} loading`}
        aria-busy="true"
      >
        <LoadingRegion label={loadingLabel ?? "Loading records"} />
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        className={`adm-scroll-table adm-scroll-table--state ${densityClass}`}
        role="region"
        aria-label={`${caption} error`}
      >
        {/* The Retry control renders only when a retry action exists; a
            failure-state button must never fire a noop. */}
        <LoadError what={loadError ?? caption} onRetry={onRetry} />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div
        className={`adm-scroll-table adm-scroll-table--state ${densityClass}`}
        role="region"
        aria-label={`${caption} results`}
      >
        {emptyState}
      </div>
    );
  }

  return (
    <>
      <div
        className={`adm-scroll-table ${densityClass}`}
        role="region"
        aria-label={`${caption} table`}
        tabIndex={openRow || rowHref ? undefined : 0}
        {...(tourTarget ? { "data-tour": tourTarget } : {})}
      >
        <table>
          <caption className="admin-kit-sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  style={column.width ? { width: column.width } : undefined}
                  className={column.align === "end" ? "adm-scroll-table__align--end" : undefined}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className={openRow || rowHref ? "adm-table-row--interactive" : undefined}
                onClick={openRow || rowHref ? activateTableRow : undefined}
              >
                {columns.map((column, index) => (
                  <td
                    key={column.key}
                    className={column.align === "end" ? "adm-scroll-table__align--end" : undefined}
                  >
                    {index === 0 && (openRow || rowHref) ? (
                      rowHref ? (
                        <GuardedLink
                          data-row-opener
                          data-row-key={rowKey(row)}
                          {...rowLinkProps(row, rowHref(row))}
                          aria-label={rowLabel(row)}
                        >
                          {column.render(row)}
                        </GuardedLink>
                      ) : (
                        <button
                          type="button"
                          data-row-opener
                          data-row-key={rowKey(row)}
                          className="adm-scroll-table__open"
                          aria-label={rowLabel(row)}
                          onClick={() => openRow?.(row)}
                        >
                          {column.render(row)}
                        </button>
                      )
                    ) : (
                      column.render(row)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul
        className={`adm-scroll-list adm-scroll-list--density-${rowDensity}`}
        aria-label={caption}
        tabIndex={openRow || rowHref ? undefined : 0}
      >
        {rows.map((row, index) => {
          const descriptionId = `${listId}-row-${index}`;
          const content = (
            <span className="adm-scroll-list__text">
              <span className="adm-scroll-list__primary">{mobile.primary(row)}</span>
              <span className="adm-scroll-list__meta" id={`${descriptionId}-meta`}>
                {mobile.meta(row)}
              </span>
            </span>
          );
          const trailing = mobile.trailing?.(row);
          // The trailing slot routinely carries the StatusChip: it stays in
          // the accessibility tree. A decorative trailing node must mark
          // itself decorative at the call site instead.
          const trailingNode = trailing ? (
            <span className="adm-scroll-list__trailing" id={`${descriptionId}-status`}>
              {trailing}
            </span>
          ) : null;
          const href = rowHref?.(row);
          if (href) {
            return (
              <li key={rowKey(row)}>
                <GuardedLink
                  data-row-key={rowKey(row)}
                  {...rowLinkProps(row, href)}
                  aria-label={rowLabel(row)}
                  aria-describedby={`${descriptionId}-meta${trailing ? ` ${descriptionId}-status` : ""}`}
                  className="adm-scroll-list__button"
                >
                  {content}
                  {trailingNode}
                </GuardedLink>
              </li>
            );
          }
          if (openRow) {
            return (
              <li key={rowKey(row)}>
                <button
                  type="button"
                  data-row-key={rowKey(row)}
                  className="adm-scroll-list__button"
                  aria-label={rowLabel(row)}
                  aria-describedby={`${descriptionId}-meta${trailing ? ` ${descriptionId}-status` : ""}`}
                  onClick={() => openRow(row)}
                >
                  {content}
                  {trailingNode}
                </button>
              </li>
            );
          }
          // A row with no opener is information, not a control: render the
          // same layout without button semantics so keyboard users never land
          // on a control that does nothing.
          return (
            <li key={rowKey(row)}>
              <div className="adm-scroll-list__button adm-scroll-list__button--static">
                {content}
                {trailingNode}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function ScrollTableEmpty({ title, description }: { title: string; description?: string }) {
  return <EmptyState title={title} description={description} variant="true-empty" embedded />;
}

export function ScrollTableNoMatches({ onReset }: { onReset?: () => void }) {
  return (
    <EmptyState
      title="No matches"
      description="Try a different search or reset the filters."
      variant="no-matches"
      embedded
    >
      {onReset ? (
        <button type="button" className="adm-btn adm-btn--secondary" onClick={onReset}>
          Reset filters
        </button>
      ) : null}
    </EmptyState>
  );
}
