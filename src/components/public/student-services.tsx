"use client";

import { useRef } from "react";
import type { StudentServicesState } from "@/domain/student-services";
import IntentLink from "./intent-link";
import { useSectionArrival } from "./section-arrival";

export function StudentServices({
  state,
  attendanceHref = "/attendance",
}: {
  state: StudentServicesState;
  attendanceHref?: string;
}) {
  const root = useRef<HTMLElement>(null);
  useSectionArrival(root, ".student-services-content", state);
  if (!state.showPayments && !state.showAttendance) return null;
  return (
    <section id="services" className="student-services" aria-labelledby="services-title" ref={root}>
      <div className="student-services-content">
        <header className="public-section-heading">
          <p className="public-section-eyebrow">For students</p>
          <h2 id="services-title">Student services</h2>
          <p className="student-services-lede">
            {state.showPayments && state.showAttendance
              ? "Pay council fees and get your event pass here. No account needed."
              : state.showPayments
                ? "Pay council fees or check a payment. No account needed."
                : "Get your event pass or submit an excuse. No account needed."}
          </p>
        </header>
        <div className="student-services-actions">
          {state.showPayments ? (
            <IntentLink href="/pay" className="ds-button ds-button--primary">
              Payment
            </IntentLink>
          ) : null}
          {state.showAttendance ? (
            <IntentLink href={attendanceHref} className="ds-button ds-button--secondary">
              Attendance
            </IntentLink>
          ) : null}
          {state.showPayments ? (
            <IntentLink href="/pay/status" className="hds-link">
              Check a payment
            </IntentLink>
          ) : null}
        </div>
      </div>
    </section>
  );
}
