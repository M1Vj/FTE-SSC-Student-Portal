import { useId, type HTMLAttributes, type ReactNode } from "react";
import { GuardedLink } from "./guarded-link";
import { ErrorSummaryHandle } from "./states";
import { lookupStatus } from "./status-registry";

type WithChildren = { children: ReactNode };

export type PageHeaderProps = {
  title: string;
  description?: string;
  primaryAction?: ReactNode;
  secondaryActions?: ReactNode;
  backHref?: string;
  backLabel?: string;
  /** @deprecated Use primaryAction or secondaryActions. */
  actions?: ReactNode;
};

/** @deprecated v2: the page title now lives in the top bar via usePageTitle; use PageToolbar for actions. */
export function PageHeader({
  title,
  description,
  primaryAction,
  secondaryActions,
  backHref,
  backLabel = "Back",
  actions,
}: PageHeaderProps) {
  const actionsContent =
    primaryAction || secondaryActions ? (
      <div className="admin-kit-page-header__actions">
        {secondaryActions ? (
          <div className="admin-kit-page-header__secondary">{secondaryActions}</div>
        ) : null}
        {primaryAction ? (
          <div className="admin-kit-page-header__primary">{primaryAction}</div>
        ) : null}
      </div>
    ) : actions ? (
      <div className="admin-kit-page-header__actions">{actions}</div>
    ) : null;

  return (
    <div className="admin-ui-page-header admin-kit-page-header">
      <div className="admin-kit-page-header__content">
        {backHref ? (
          <GuardedLink className="admin-ui-back admin-kit-back" href={backHref}>
            <span aria-hidden="true">←</span> {backLabel}
          </GuardedLink>
        ) : null}
        <div className="admin-kit-page-header__title">{title}</div>
        {description ? <p>{description}</p> : null}
      </div>
      {actionsContent}
    </div>
  );
}

type CardElement = "section" | "div";
export type CardProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  padding?: "md" | "lg";
  as?: CardElement;
};

export function Card({
  title,
  description,
  actions,
  padding = "md",
  as = "section",
  className = "",
  children,
  ...props
}: CardProps) {
  const headingId = useId();
  const Element = as;
  const classes = ["admin-ui-card", "admin-kit-card", `admin-kit-card--${padding}`, className]
    .filter(Boolean)
    .join(" ");

  return (
    <Element
      {...props}
      className={classes}
      aria-labelledby={title ? (props["aria-labelledby"] ?? headingId) : props["aria-labelledby"]}
    >
      {title || description || actions ? (
        <header className="admin-kit-card__header">
          <div>
            {title ? (
              <h2 className="admin-kit-card__title" id={headingId}>
                {title}
              </h2>
            ) : null}
            {description ? <p className="admin-kit-card__description">{description}</p> : null}
          </div>
          {actions ? <div className="admin-kit-card__actions">{actions}</div> : null}
        </header>
      ) : null}
      <div className="admin-kit-card__body">{children}</div>
    </Element>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
  ...props
}: HTMLAttributes<HTMLElement> &
  WithChildren & { title: string; description?: string; actions?: ReactNode }) {
  return (
    <section className="admin-ui-section" {...props}>
      <header>
        <div>
          <h2>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function StatTile({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="admin-ui-stat">
      <div className="admin-ui-stat-top">
        <span>{label}</span>
        {icon ? <span aria-hidden="true">{icon}</span> : null}
      </div>
      <strong>{value}</strong>
      {detail ? <small>{detail}</small> : null}
    </div>
  );
}

export type StatTone = "default" | "positive" | "warning" | "danger";
export type StatItem = {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  href?: string;
  tone?: StatTone;
};

/** @deprecated v2: list pages show no summary tiles; Finances uses KeyFigures in the surface header. */
export function StatStrip({ items }: { items: readonly StatItem[] }) {
  if (process.env.NODE_ENV !== "production" && items.length > 4) {
    throw new Error("StatStrip supports at most four items.");
  }

  return (
    <dl className="admin-kit-stat-strip">
      {items.map((item, index) => {
        const content = (
          <>
            <dt className="admin-kit-stat__label">
              {item.href ? (
                <GuardedLink href={item.href}>
                  {item.label}
                  <span className="admin-kit-stat__arrow" aria-hidden="true">
                    ↗
                  </span>
                </GuardedLink>
              ) : (
                item.label
              )}
            </dt>
            <dd className="admin-kit-stat__value">{item.value}</dd>
            {item.detail ? <dd className="admin-kit-stat__detail">{item.detail}</dd> : null}
          </>
        );
        const className = `admin-kit-stat admin-kit-stat--${item.tone ?? "default"}${item.href ? " admin-kit-stat--linked" : ""}`;
        return (
          <div className={className} key={`${item.label}::${index}`}>
            {content}
          </div>
        );
      })}
    </dl>
  );
}

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info";
/** @deprecated v2: use StatusChip. Kept so in-flight pages compile; renders the same chip. */
export function Badge({ tone = "neutral", children }: WithChildren & { tone?: BadgeTone }) {
  const mapped: StatusChipTone =
    tone === "success"
      ? "success"
      : tone === "warning"
        ? "warning"
        : tone === "danger"
          ? "danger"
          : "neutral";
  return <StatusChip tone={mapped}>{children}</StatusChip>;
}

export type StatusChipTone =
  | "default"
  | "neutral"
  | "positive"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "muted";
const STATUS_TONE_MAP: Record<
  StatusChipTone,
  "neutral" | "success" | "warning" | "danger" | "info" | "muted"
> = {
  default: "neutral",
  neutral: "neutral",
  positive: "success",
  success: "success",
  warning: "warning",
  danger: "danger",
  info: "info",
  muted: "muted",
};
/** One status registry keyed by domain + state. `tone` stays only as a compat escape hatch. */
export function getStatusTone(domain: string, state: string): StatusChipTone {
  const status = lookupStatus(domain, state);
  if (status) return status.tone;
  const key = `${domain}:${state}`.toLowerCase();
  if (/(^|:)(void|voided|failed|rejected|inactive|off|expired)(:|$)/.test(key)) return "danger";
  if (/(^|:)(approved|published|completed|active|resolved|current|sent|attended)(:|$)/.test(key))
    return "success";
  if (/(^|:)(draft|proposed|pending|waiting|invited|scheduled|upcoming)(:|$)/.test(key))
    return "warning";
  if (/(^|:)(archived|former|unpublished)(:|$)/.test(key)) return "muted";
  return "info";
}
export function StatusChip({
  tone,
  domain,
  state,
  children,
}: WithChildren & { tone?: StatusChipTone; domain?: string; state?: string }) {
  // Existing project lists pass a tone and plain text. Keep those chips on the
  // same registry as domain-aware callers until the lists pass domain and state.
  const projectStatus =
    domain === undefined && typeof children === "string"
      ? (lookupStatus("project-workflow", children) ?? lookupStatus("project-visibility", children))
      : undefined;
  const resolved =
    projectStatus?.tone ??
    tone ??
    (domain !== undefined && state !== undefined ? getStatusTone(domain, state) : "default");
  return (
    <span className="adm-status-chip" data-tone={STATUS_TONE_MAP[resolved]}>
      {children}
    </span>
  );
}

export type Column<Row> = { key: string; heading: string; render: (row: Row) => ReactNode };
export function Table<Row>({
  caption,
  columns,
  rows,
  rowKey,
  empty,
}: {
  caption: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  empty?: ReactNode;
}) {
  const tableId = useId().replaceAll(":", "");
  if (rows.length === 0) {
    return (
      <EmptyState title="No results" description="There is nothing to show yet.">
        {empty}
      </EmptyState>
    );
  }

  return (
    <div className="admin-ui-table-wrap">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} id={`${tableId}-${column.key}`} scope="col">
                {column.heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td
                  key={column.key}
                  headers={`${tableId}-${column.key}`}
                  data-label={column.heading}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  children,
  variant,
  announce = true,
  embedded = false,
  icon,
  className = "",
}: {
  title: string;
  description?: string;
  children?: ReactNode;
  /** "true-empty" = nothing belongs here yet; "no-matches" = filters/search hide everything. */
  variant?: "true-empty" | "no-matches";
  /** Set false when a persistent status region announces changes separately. */
  announce?: boolean;
  /** Render without the outer border inside a Surface/table region that already owns the boundary. */
  embedded?: boolean;
  /** 20px line icon rendered in the 40px primary-soft medallion. */
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`admin-ui-empty admin-kit-empty-state${embedded ? " adm-empty--embedded" : ""} ${className}`.trim()}
      role={announce ? "status" : undefined}
      data-variant={variant}
      data-empty-variant={variant}
    >
      <span className="admin-kit-empty-state__icon" aria-hidden="true">
        {icon ?? (
          <svg
            viewBox="0 0 20 20"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            focusable="false"
          >
            <path d="M3 5h14v12H3zM3 9h4l1 2h4l1-2h4M6 3h8" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {children}
    </div>
  );
}

export function Skeleton({
  label = "Loading",
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={`admin-ui-skeleton admin-kit-skeleton ${className}`.trim()}
      role="status"
      aria-label={label}
    />
  );
}

export function PreviewBanner() {
  return (
    <div className="admin-ui-preview" role="status">
      <strong>Preview workspace</strong>
      <span>Changes here aren’t saved while the database is disconnected.</span>
    </div>
  );
}

/** @deprecated v3: test mode belongs in the account menu and avatar dot. */
export function TestModeNotice({ reason }: { reason: string }) {
  return (
    <aside className="admin-kit-test-mode" role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 11v5m0-8h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <div className="admin-kit-test-mode__content">
        <p>Test mode: changes stay on this computer and don&apos;t reach the live site.</p>
        <details>
          <summary>Learn more</summary>
          <p>{reason}</p>
        </details>
      </div>
    </aside>
  );
}

export type ErrorSummaryItem =
  | { fieldId: string; message: string; label?: string }
  | { id: string; message: string; label?: string };
export function ErrorSummary({
  errors,
  title = "There is a problem",
}: {
  errors: readonly ErrorSummaryItem[];
  title?: string;
}) {
  const headingId = useId();
  return (
    <ErrorSummaryHandle
      errors={errors.map((error) => ({
        ...error,
        id: "fieldId" in error ? error.fieldId : error.id,
      }))}
      title={title}
      headingId={headingId}
      className="admin-kit-error-summary"
    />
  );
}
