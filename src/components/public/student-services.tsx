"use client";

import { useRef } from "react";
import { paymentAvailability, type StudentServicesState } from "@/domain/student-services";
import IntentLink from "./intent-link";
import { useSectionArrival } from "./section-arrival";

function serviceDescription(state: StudentServicesState) {
  if (state.showAttendance && state.attendanceUnavailable) {
    return state.showPayments && paymentAvailability(state) === "unknown"
      ? "Fee collections and attendance listings are temporarily unavailable."
      : "Attendance listings are temporarily unavailable.";
  }
  if (!state.showPayments) return "Get your event pass or submit an excuse.";
  if (paymentAvailability(state) === "unknown")
    return "The list of fee collections is temporarily unavailable.";
  if (!state.showAttendance) return "Pay council fees when collections are open.";
  return state.paymentOpen
    ? "Pay council fees and get your event pass."
    : "Find event passes and check payment status.";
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
  const availability = paymentAvailability(state);
  const statusIsPrimary = state.showPayments && availability !== "open";
  return (
    <section id="services" className="student-services" aria-labelledby="services-title" ref={root}>
      <div className="student-services-content">
        <header className="public-section-heading">
          <p className="public-section-eyebrow">For students</p>
          <h2 id="services-title">Student services</h2>
          <p className="student-services-lede" role="status">
            {serviceDescription(state)} No account needed.
            {state.showPayments && " Check payment status with your PAY code and student ID."}
          </p>
        </header>
        <div className="student-services-actions">
          {statusIsPrimary ? (
            <IntentLink href="/pay/status" className="ds-button ds-button--primary">
              Check a payment
            </IntentLink>
          ) : null}
          {state.showPayments ? (
            <IntentLink
              href="/pay"
              className={`ds-button ${statusIsPrimary ? "ds-button--secondary" : "ds-button--primary"}`}
            >
              Payment
            </IntentLink>
          ) : null}
          {state.showAttendance ? (
            <IntentLink href={attendanceHref} className="ds-button ds-button--secondary">
              Attendance
            </IntentLink>
          ) : null}
          {state.showPayments && !statusIsPrimary ? (
            <IntentLink href="/pay/status" className="hds-link">
              Check a payment
            </IntentLink>
          ) : null}
        </div>
      </div>
    </section>
  );
}
