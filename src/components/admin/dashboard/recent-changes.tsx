"use client";

import { useRef, useState } from "react";
import { Dialog } from "@/components/admin/ui/dialogs";
import { ScrollTable } from "@/components/admin/ui/scroll-table";
import { Surface } from "@/components/admin/ui/surface";
import type { RecentRow } from "./dashboard-data";
import { ScrollRegion } from "./scroll-region";

const scope =
  "Up to 50 actions you can view across terms, drawn from the latest 200. Repeated actions are grouped.";

function groupedActionsLabel(meta: string): string | undefined {
  // The leading comma is load-bearing: this sentence renders directly after
  // the "xN" marker with no separating node, so text that starts with a digit
  // would fuse with the marker ("x6" + "6 similar..." reads as "x66") and
  // corrupt any reader that parses the marker back out of the text.
  const count = meta.match(/×(\d+)$/)?.[1];
  return count ? `, ${count} similar actions shown together` : undefined;
}

/**
 * The grouped count reaches assistive technology as real text. A title
 * attribute is unreachable by keyboard and is not reliably announced, so the
 * same sentence is also rendered screen-reader-only, inside the meta line.
 */
function GroupedCount({ meta }: { meta: string }) {
  const label = groupedActionsLabel(meta);
  if (!label) return null;
  return <span className="admin-kit-sr-only">{label}</span>;
}

export function RecentChanges({
  rows,
  all,
}: {
  rows: readonly RecentRow[];
  all: readonly RecentRow[];
}) {
  const [open, setOpen] = useState(false);
  const viewAllRef = useRef<HTMLButtonElement>(null);
  return (
    <Surface
      header={{
        title: "Recent activity",
        help: "dashboard.activity",
        end:
          all.length > 0 ? (
            <button
              ref={viewAllRef}
              type="button"
              className="dash-head-link"
              aria-haspopup="dialog"
              onClick={() => setOpen(true)}
            >
              View all
            </button>
          ) : undefined,
      }}
      tourTarget="dashboard-activity"
      label="Recent activity"
    >
      <p className="dash-activity-meta">{scope}</p>
      {rows.length === 0 ? (
        <p className="dash-quiet" role="status">
          No recent activity to show you.
        </p>
      ) : (
        <ScrollRegion label="Recent activity items">
          <ul className="dash-activity-list">
            {rows.map((row) => (
              <li key={row.key} className="dash-activity-row">
                <p className="dash-activity-text">{row.text}</p>
                <p className="dash-activity-meta">
                  {row.meta}
                  <GroupedCount meta={row.meta} />
                </p>
              </li>
            ))}
          </ul>
        </ScrollRegion>
      )}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        returnFocus={() => viewAllRef.current}
        title="Recent activity"
        help="dashboard.activity-all"
        size="md"
      >
        <p className="dash-activity-meta">{scope}</p>
        <ScrollRegion label="Recent activity list" scrollParent="dialog">
          <ScrollTable<RecentRow>
            caption="Recent activity"
            columns={[
              {
                key: "activity",
                header: "Activity",
                render: (row) => row.text,
              },
              {
                key: "when",
                header: "When",
                align: "end",
                render: (row) => (
                  <span>
                    {row.meta}
                    <GroupedCount meta={row.meta} />
                  </span>
                ),
              },
            ]}
            rows={all}
            rowKey={(row) => row.key}
            rowLabel={(row) => `${row.text}, ${row.meta}`}
            mobile={{
              primary: (row) => row.text,
              meta: (row) => (
                <span>
                  {row.meta}
                  <GroupedCount meta={row.meta} />
                </span>
              ),
            }}
            emptyState={
              <p className="dash-quiet" role="status">
                No recent activity to show you.
              </p>
            }
            scrollMode="dialog"
          />
        </ScrollRegion>
      </Dialog>
    </Surface>
  );
}
