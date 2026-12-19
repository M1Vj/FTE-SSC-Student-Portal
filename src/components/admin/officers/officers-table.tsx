"use client";

import type { ReactNode } from "react";
import { ScrollTable, StatusChip } from "@/components/admin/ui";
import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";
import { OfficerAvatar } from "./officer-photo";
import { officerAttendance, officersHref, type AttendanceSummary } from "./officers-helpers";

type OfficerRow = Omit<AdminOfficer, "attended" | "percentage"> & AttendanceSummary;

function OfficerName({ officer }: { officer: AdminOfficer | OfficerRow }) {
  return (
    <span className="admin-officers-name">
      <OfficerAvatar officer={officer} />
      <span className="admin-officers-name__text">
        <span>{officer.name}</span>
        <span className="admin-officers-name__email">{officer.email || "No email"}</span>
      </span>
    </span>
  );
}

function AttendanceValue({ row }: { row: OfficerRow }) {
  if (row.percentage === null) return <span className="admin-officers-attendance-none">—</span>;
  return (
    <span className="admin-officers-attendance">
      <span>{row.percentage}%</span>
      <span
        className="admin-officers-attendance__track"
        role="progressbar"
        aria-label={`${row.name} attendance`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={row.percentage}
      >
        <span className="admin-officers-attendance__fill" style={{ width: `${row.percentage}%` }} />
      </span>
    </span>
  );
}

export function OfficersTable({
  officers,
  meetings,
  paramsText,
  emptyState,
}: {
  officers: readonly AdminOfficer[];
  meetings: readonly AdminMeeting[];
  paramsText: string;
  emptyState: ReactNode;
}) {
  const rows: OfficerRow[] = officers.map((officer) => ({
    ...officer,
    ...officerAttendance(officer.id, meetings),
  }));
  return (
    <ScrollTable<OfficerRow>
      caption="Officers"
      columns={[
        { key: "officer", header: "Officer", render: (row) => <OfficerName officer={row} /> },
        { key: "position", header: "Position", width: "160px", render: (row) => row.position },
        { key: "committee", header: "Committee", width: "180px", render: (row) => row.committee },
        {
          key: "attendance",
          header: "Attendance",
          width: "120px",
          align: "end",
          render: (row) => <AttendanceValue row={row} />,
        },
        {
          key: "status",
          header: "Status",
          width: "100px",
          render: (row) => (
            <StatusChip tone={row.active ? "success" : "muted"}>
              {row.active ? "Active" : "Former"}
            </StatusChip>
          ),
        },
      ]}
      rows={rows}
      rowKey={(row) => row.id}
      rowHref={(row) => officersHref(paramsText, { id: row.id })}
      rowLabel={(row) => `Open ${row.name}`}
      mobile={{
        primary: (row) => row.name,
        meta: (row) => (
          <>
            {[row.position, row.committee].filter(Boolean).join(" · ")}
            {row.percentage !== null && (
              <>
                {" "}
                ·{" "}
                <span className="admin-officers-mobile-attendance">
                  {row.percentage}% attendance
                </span>
              </>
            )}
            {row.email && <span className="admin-officers-mobile-email">{row.email}</span>}
          </>
        ),
        trailing: (row) => (
          <StatusChip tone={row.active ? "success" : "muted"}>
            {row.active ? "Active" : "Former"}
          </StatusChip>
        ),
      }}
      emptyState={emptyState}
    />
  );
}
