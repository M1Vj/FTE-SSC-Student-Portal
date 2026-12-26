"use client";

import { useRef } from "react";
import type { StudentServicesState } from "@/domain/student-services";
import IntentLink from "./intent-link";
import { useSectionArrival } from "./section-arrival";

function serviceDescription(state: StudentServicesState) {
  if (!state.showPayments) return "Get your event pass or submit an excuse.";
  if (!state.showAttendance) return "Pay council fees when collections are open.";
  return state.paymentOpen
    ? "Pay council fees and get your event pass here."
    : "Find event passes and check for open collections.";
}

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
            {serviceDescription(state)} No account needed.
            {state.showPayments && " Check payment status with your PAY code and student ID."}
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
