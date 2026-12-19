import type { ReactNode } from "react";
import { HelpTip } from "../help/help-tip";

export type SurfaceHeader = {
  title?: string;
  start?: ReactNode;
  end?: ReactNode;
  help?: string;
};

export type SurfaceProps = {
  header?: SurfaceHeader;
  footer?: ReactNode;
  /** @deprecated v2: use variant="list". */
  flush?: boolean;
  /** "standard" (default sections) or "list" (toolbar-driven lists with a table). */
  variant?: "standard" | "list";
  children: ReactNode;
  label?: string;
  id?: string;
  tourTarget?: string;
};

export type SurfaceHeaderProps = SurfaceHeader;

export function Surface({
  header,
  footer,
  flush = false,
  variant,
  children,
  label,
  id,
  tourTarget,
}: SurfaceProps) {
  const resolved = variant ?? (flush ? "list" : "standard");
  const headerContent =
    header &&
    (header.title !== undefined || header.start !== undefined || header.end !== undefined) ? (
      <div className="adm-surface__header">
        <div className="adm-surface__header-start">
          {header.title !== undefined ? (
            <h2 className="adm-surface__title">
              {header.title}
              {header.help ? <HelpTip id={header.help} /> : null}
            </h2>
          ) : (
            header.start
          )}
        </div>
        {header.end !== undefined ? (
          <div className="adm-surface__header-end">{header.end}</div>
        ) : null}
      </div>
    ) : null;

  return (
    <section
      className={`adm-surface adm-surface--${resolved}`}
      aria-label={label ?? header?.title}
      {...(id ? { id } : {})}
      {...(tourTarget ? { "data-tour": tourTarget } : {})}
    >
      {headerContent}
      <div className="adm-surface__body">{children}</div>
      {footer !== undefined && footer !== null ? (
        <div className="adm-surface__footer">{footer}</div>
      ) : null}
    </section>
  );
}
