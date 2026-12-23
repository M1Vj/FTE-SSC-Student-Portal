"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import {
  FIELD_LABELS,
  type IdentityField,
  type PublicAttendanceEvent,
} from "@/domain/event-attendance";
import {
  STUDENT_DETAIL_PLACEHOLDER_LABELS,
  type StudentDetailPlaceholders,
} from "@/domain/student-detail-placeholders";

export function AttendanceBreadcrumb({ detail }: { detail: string }) {
  return (
    <nav className="event-crumb ea-breadcrumb" aria-label="Breadcrumb">
      <Link href="/">Home</Link>
      <span aria-hidden="true">/</span>
      <Link href="/attendance">Attendance</Link>
      <span aria-hidden="true">/</span>
      <span aria-current="page">{detail}</span>
    </nav>
  );
}

const EVENT_DATE = new Intl.DateTimeFormat("en-PH", {
  weekday: "short",
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatEventDate(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(time) ? EVENT_DATE.format(time) : date;
}

export function AttendanceHeader({ event }: { event: PublicAttendanceEvent }) {
  return (
    <header className="ea-task-heading">
      <h1>{event.title}</h1>
      <p className="ea-meta">
        <time dateTime={event.date}>{formatEventDate(event.date)}</time>
        {event.venue && ` · ${event.venue}`}
      </p>
      <p className="ea-bring-id">Bring your school ID.</p>
    </header>
  );
}

export function focusAttendance(
  target: HTMLElement | null,
  block: ScrollLogicalPosition = "start",
) {
  if (!target) return;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block });
}

export function AttendanceAlert({
  id,
  message,
  focusOnMessage = true,
}: {
  id: string;
  message: string;
  focusOnMessage?: boolean;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message && focusOnMessage) focusAttendance(ref.current, "center");
  }, [message, focusOnMessage]);

  if (!message) return null;
  return (
    <p id={id} ref={ref} role="alert" tabIndex={-1} className="ea-alert">
      <span aria-hidden="true">⚠</span> {message}
    </p>
  );
}

export type IdentityInput = IdentityField | "studentId";

/** The field a "must follow the format" message is about, so it can be shown beside that field. */
export function formatErrorField(message: string, fields: readonly IdentityInput[]) {
  return fields.find((field) =>
    message.startsWith(`${STUDENT_DETAIL_PLACEHOLDER_LABELS[field]} must follow`),
  );
}

export function IdentityFields({
  fields,
  errorId,
  error = "",
  invalid = [],
  values,
  nameHint,
  placeholders,
}: {
  fields: IdentityInput[];
  errorId?: string;
  /** Pass the form's message so a format error renders under its own field. */
  error?: string;
  invalid?: readonly IdentityInput[];
  values?: Record<string, string>;
  nameHint?: string;
  placeholders?: Partial<StudentDetailPlaceholders>;
}) {
  const inlineField = formatErrorField(error, fields);
  return fields.map((field) => {
    const isName = field === "name";
    const hasError = field === inlineField || invalid.includes(field);
    const description = [isName && nameHint, hasError && errorId].filter(Boolean).join(" ");
    return (
      <div className="ea-input-field" key={field}>
        <label htmlFor={`ea-field-${field}`}>{FIELD_LABELS[field]}</label>
        <input
          id={`ea-field-${field}`}
          name={field}
          required
          placeholder={placeholders?.[field]?.trim() || undefined}
          defaultValue={values?.[field]}
          maxLength={field === "studentId" ? 64 : 120}
          autoComplete={isName ? "name" : "off"}
          aria-invalid={hasError || undefined}
          aria-describedby={description || undefined}
        />
        {isName && nameHint && (
          <p className="ea-hint" id={nameHint}>
            Enter your full name as listed in your school or event records, including your middle
            name if listed. Use the same name order.
          </p>
        )}
        {field === inlineField && errorId && (
          <AttendanceAlert id={errorId} message={error} focusOnMessage={false} />
        )}
      </div>
    );
  });
}
