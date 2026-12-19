import type { ReactNode } from "react";
import Link from "next/link";
import { CheckIcon, ClockIcon, InboxIcon } from "./icons";

type StatusValue =
  | "Completed"
  | "Ongoing"
  | "Proposed"
  | "Approved"
  | "Published"
  | "Archived"
  | "Draft"
  | "New"
  | "In review"
  | "Resolved"
  | "Present"
  | "Absent"
  | "Late"
  | "Excused"
  | "Unexcused"
  | "Unrecorded";

/* Round 16 H3: dual-bind `status status-<slug> pill <slug>` RETAINED —
   single-bind (`status status-<slug>` only) would break visuals because the
   pill slug is load-bearing: tokens.css has no .status-absent/.status-present
   hyphen rules, so single-bind Absent/Present would lose token variant color,
   and tests/primitives.test.ts asserts the `pill` + bare-slug classes.
   Do not drop the pill slug without adding hyphen aliases first. */
export function StatusText({ status }: { status: StatusValue }) {
  const statusSlug = status.toLowerCase().replaceAll(" ", "-");
  const className = `status status-${statusSlug} pill ${statusSlug}`;
  /* Round 17: Absent rebound to the neutral icon (InboxIcon, like Unrecorded)
     — CheckIcon implied recorded-good; zero production emitters of Absent and
     StatusValue "Absent" is KEPT (reserved tests/primitives.test.ts locked). */
  const Icon =
    status === "Ongoing" || status === "In review" || status === "Late"
      ? ClockIcon
      : status === "Absent" ||
          status === "Proposed" ||
          status === "Archived" ||
          status === "Draft" ||
          status === "New" ||
          status === "Excused" ||
          status === "Unexcused" ||
          status === "Unrecorded"
        ? InboxIcon
        : CheckIcon;
  return (
    <span className={`${className} status-with-icon`}>
      <Icon className="icon" />
      {status}
    </span>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="empty-state" role="status">
      <InboxIcon className="icon" />
      <h3>{title}</h3>
      <p>{children}</p>
    </section>
  );
}

export function PageHeading({
  eyebrow,
  title,
  summary,
}: {
  eyebrow?: string;
  title: string;
  summary?: string;
}) {
  return (
    <header className="page-heading">
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      <h1>{title}</h1>
      {summary ? <p className="page-summary">{summary}</p> : null}
    </header>
  );
}

export function SectionHeading({
  title,
  note,
  action,
  id,
}: {
  title: string;
  note?: string;
  action?: ReactNode;
  id?: string;
}) {
  return (
    <div className="section-heading">
      <div>
        <h2 id={id}>{title}</h2>
        {note ? <p className="section-note">{note}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Button({
  children,
  href,
  variant = "default",
  type = "button",
  onClick,
  disabled,
}: {
  children: ReactNode;
  href?: string;
  variant?: "default" | "primary" | "quiet";
  type?: "button" | "submit";
  onClick?: () => void;
  disabled?: boolean;
}) {
  if (href)
    return (
      <Link className={`button button-${variant}`} href={href}>
        {children}
      </Link>
    );
  return (
    <button
      className={`button button-${variant}`}
      type={type}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
