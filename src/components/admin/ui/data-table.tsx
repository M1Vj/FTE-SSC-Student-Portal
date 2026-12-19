"use client";

import type { ReactNode } from "react";
import { GuardedLink } from "./guarded-link";
import { EmptyState } from "./core";
import { activateTableRow } from "./row-activation";

export type DataTableSort =
  | { key: string; dir: "asc" | "desc"; direction?: "asc" | "desc" }
  | { key: string; direction: "asc" | "desc"; dir?: "asc" | "desc" };
export type DataTableSortDirection = "asc" | "desc";
export type DataTableColumn<Row> = {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  align?: "left" | "center" | "right" | "start" | "end";
  sortable?: boolean;
  primary?: boolean;
  hideOnMobile?: boolean;
};

export type DataTableProps<Row> = {
  caption: string;
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  rowHref?: (row: Row) => string;
  sort?: DataTableSort | null;
  onSortChange?: (key: string, direction: DataTableSortDirection) => void;
  empty?: ReactNode;
  emptyVariant?: "true-empty" | "no-matches";
};

function alignmentClass(align: DataTableColumn<unknown>["align"]) {
  if (!align || align === "left") return "";
  const normalized = align === "right" ? "end" : align === "center" ? "center" : align;
  return `adm-data-table__align--${normalized}`;
}

export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  rowHref,
  sort,
  onSortChange,
  empty,
  emptyVariant = "true-empty",
}: DataTableProps<Row>) {
  if (rows.length === 0) {
    return (
      <div role="region" aria-label={caption}>
        <EmptyState
          variant={emptyVariant}
          title={emptyVariant === "no-matches" ? "No matches" : "No results"}
          description={
            emptyVariant === "no-matches"
              ? "Try changing your search or filters."
              : "There is nothing to show yet."
          }
        >
          {empty}
        </EmptyState>
      </div>
    );
  }

  const mobileColumns = columns.filter((column) => !column.hideOnMobile);
  const primaryColumn = mobileColumns.find((column) => column.primary) ?? mobileColumns[0];

  function renderCell(column: DataTableColumn<Row>, row: Row) {
    const value = column.cell(row);
    const href = rowHref?.(row);
    return href && column === primaryColumn ? (
      <GuardedLink data-row-opener href={href}>
        {value}
      </GuardedLink>
    ) : (
      value
    );
  }

  return (
    <div className="adm-data-table">
      <div className="adm-data-table__desktop admin-kit-data-table__desktop">
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => {
                const currentDirection = sort?.dir ?? sort?.direction;
                const isSorted = sort?.key === column.key && currentDirection !== undefined;
                const nextDirection = isSorted && currentDirection === "asc" ? "desc" : "asc";
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={
                      isSorted
                        ? currentDirection === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                    className={alignmentClass(column.align)}
                  >
                    {column.sortable ? (
                      <button
                        type="button"
                        className="adm-data-table__sort"
                        disabled={!onSortChange}
                        onClick={() => onSortChange?.(column.key, nextDirection)}
                      >
                        {column.header}
                        <span aria-hidden="true">
                          {isSorted ? (currentDirection === "asc" ? " ↑" : " ↓") : " ↕"}
                        </span>
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className={rowHref ? "adm-table-row--interactive" : undefined}
                onClick={rowHref ? activateTableRow : undefined}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={alignmentClass(column.align)}
                    data-label={typeof column.header === "string" ? column.header : column.key}
                  >
                    {renderCell(column, row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="adm-data-table__mobile admin-kit-data-table__mobile" aria-label={caption}>
        {rows.map((row) => {
          const href = rowHref?.(row);
          return (
            <li className="adm-data-table__card" key={rowKey(row)}>
              {primaryColumn ? (
                <p className="adm-data-table__primary">
                  {href ? (
                    <GuardedLink href={href}>{primaryColumn.cell(row)}</GuardedLink>
                  ) : (
                    primaryColumn.cell(row)
                  )}
                </p>
              ) : null}
              <dl>
                {mobileColumns
                  .filter((column) => column !== primaryColumn)
                  .map((column) => (
                    <div className="adm-data-table__field" key={column.key}>
                      <dt>{column.header}</dt>
                      <dd>{column.cell(row)}</dd>
                    </div>
                  ))}
              </dl>
              {href && !primaryColumn ? (
                <GuardedLink className="adm-data-table__open" href={href}>
                  Open record
                </GuardedLink>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
