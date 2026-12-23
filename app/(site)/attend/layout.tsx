import type { ReactNode } from "react";
import PublicLayout from "../(public)/layout";
import "../../../styles/events.css";
import "../../../styles/public-services.css";
import "../../../styles/event-attendance.css";
import "../../../styles/event-attendance-excuse.css";

export default function AttendanceLayout({ children }: { children: ReactNode }) {
  return (
    <PublicLayout params={Promise.resolve({})}>
      <div className="event-index public-service-page ea-task-page">{children}</div>
    </PublicLayout>
  );
}
