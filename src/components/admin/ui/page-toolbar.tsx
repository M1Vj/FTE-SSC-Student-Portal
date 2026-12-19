"use client";

import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Popover, usePopoverClose } from "./popover";
import { GuardedLink } from "./guarded-link";
import { Button, ButtonLink } from "./buttons";

export type PageToolbarFilter = { key: string; label: string; onRemove: () => void };

export type ActiveFilter = PageToolbarFilter;

export type ToolbarSecondaryAction = {
  label: string;
  onSelect?: () => void;
  href?: string;
  /** Renders the entry in the danger tone (delete, archive, unpublish). */
  danger?: boolean;
};

export type PageToolbarProps = {
  label?: string;
  resultCount?: number;
  search?: {
    label: string;
    placeholder: string;
    value: string;
    onChange: (value: string) => void;
    debounceMs?: number;
    /**
     * Callers that clear search outside the input bump this instead of
     * remounting it. The pending draft is dropped, focus stays put and typing
     * that lands before the cleared URL arrives is kept.
     */
    resetEpoch?: number;
    maxLength?: number;
    tourTarget?: string;
  };
  filter?: ReactNode;
  sort?: ReactNode;
  /** Legacy free-form secondary node (renders inline; prefer secondaryActions so it can join More actions). */
  secondary?: ReactNode;
  /** Structured secondary actions: ghost buttons inline, "More actions" menu when narrow. */
  secondaryActions?: readonly ToolbarSecondaryAction[];
  primary?: ReactNode;
  activeFilters?: readonly PageToolbarFilter[];
  onClearAll?: () => void;
  tourTarget?: string;
  /**
   * Legacy per-control help ids. Accepted silently for backward
   * compatibility and routed into the FilterMenu/SortMenu popover headers
   * (when those nodes do not already carry their own helpId). The toolbar
   * itself never renders loose HelpTip icons.
   */
  filterHelpId?: string;
  sortHelpId?: string;
};

function MoreActionsMenu({ actions }: { actions: readonly ToolbarSecondaryAction[] }) {
  const close = usePopoverClose();
  return (
    <div className="adm-more-actions" role="none">
      {actions.map((action) =>
        action.href ? (
          <GuardedLink
            key={action.label}
            className={`adm-more-actions__item${action.danger ? " is-danger" : ""}`}
            href={action.href}
            onClick={() => close()}
          >
            {action.label}
          </GuardedLink>
        ) : (
          <button
            key={action.label}
            type="button"
            className={`adm-more-actions__item${action.danger ? " is-danger" : ""}`}
            onClick={() => {
              action.onSelect?.();
              close();
            }}
          >
            {action.label}
          </button>
        ),
      )}
    </div>
  );
}

export function PageToolbar({
  label,
  resultCount,
  search,
  filter,
  sort,
  secondary,
  secondaryActions = [],
  primary,
  activeFilters = [],
  onClearAll,
  tourTarget,
  filterHelpId,
  sortHelpId,
}: PageToolbarProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [searchReset, setSearchReset] = useState(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (window.CSS?.supports("container-type: inline-size")) return;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      setCompact(width > 0 && width < 720);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const hasSecondaryActions = secondaryActions.length > 0;

  // Legacy help ids route into the popover headers (never loose icons).
  const filterNode =
    filterHelpId && isValidElement<{ helpId?: string }>(filter) && !filter.props.helpId
      ? cloneElement(filter, { helpId: filterHelpId })
      : filter;
  const sortNode = (() => {
    if (!isValidElement<{ compact?: boolean; helpId?: string }>(sort)) return sort;
    const extra: { compact?: boolean; helpId?: string } = {};
    if (compact) extra.compact = true;
    if (sortHelpId && !sort.props.helpId) extra.helpId = sortHelpId;
    return Object.keys(extra).length > 0 ? cloneElement(sort, extra) : sort;
  })();

  return (
    <div
      className={`adm-page-toolbar-wrap${compact ? " adm-toolbar--compact" : ""}`}
      ref={wrapRef}
      {...(tourTarget ? { "data-tour": tourTarget } : {})}
    >
      <div className="adm-page-toolbar" data-compact={compact ? "true" : "false"}>
        {search ? <SearchControl key={searchReset} search={search} label={label} /> : null}
        {/* Controls share the desktop row. Compact layouts keep search above
            the controls and allow long actions to wrap within the canvas. */}
        <span className="adm-page-toolbar__controls">
          {filterNode}
          {sortNode}
          {hasSecondaryActions ? (
            <>
              <span className="adm-page-toolbar__inline-actions" data-kind="secondary">
                {secondaryActions.map((action) =>
                  action.label === "Download CSV" ? (
                    action.href ? (
                      <ButtonLink key={action.label} href={action.href}>
                        Download CSV
                      </ButtonLink>
                    ) : (
                      <Button key={action.label} onClick={action.onSelect}>
                        Download CSV
                      </Button>
                    )
                  ) : action.href ? (
                    <GuardedLink
                      key={action.label}
                      className={`adm-btn adm-btn--ghost${action.danger ? " adm-btn--danger-ghost" : ""}`}
                      href={action.href}
                    >
                      {action.label}
                    </GuardedLink>
                  ) : (
                    <button
                      key={action.label}
                      type="button"
                      className={`adm-btn adm-btn--ghost${action.danger ? " adm-btn--danger-ghost" : ""}`}
                      onClick={action.onSelect}
                    >
                      {action.label}
                    </button>
                  ),
                )}
              </span>
              <span className="adm-page-toolbar__more" data-kind="secondary">
                <Popover
                  label="More actions"
                  trigger={
                    <button
                      type="button"
                      className="adm-btn adm-btn--ghost"
                      aria-haspopup="dialog"
                      aria-label="More actions"
                    >
                      <svg
                        viewBox="0 0 16 16"
                        width="16"
                        height="16"
                        aria-hidden="true"
                        fill="currentColor"
                      >
                        <circle cx="3" cy="8" r="1.5" />
                        <circle cx="8" cy="8" r="1.5" />
                        <circle cx="13" cy="8" r="1.5" />
                      </svg>
                    </button>
                  }
                >
                  <MoreActionsMenu actions={secondaryActions} />
                </Popover>
              </span>
            </>
          ) : null}
          {secondary}
          {primary ? <span className="adm-page-toolbar__primary">{primary}</span> : null}
        </span>
      </div>
      {resultCount !== undefined ? (
        <span role="status" className="admin-kit-sr-only">
          {resultCount} {resultCount === 1 ? "result" : "results"}
        </span>
      ) : null}
      {activeFilters.length > 0 ? (
        <div className="adm-active-tokens" role="group" aria-label="Active filters">
          {activeFilters.map((active) => (
            <span key={active.key} className="adm-active-token">
              {active.label}
              <button
                type="button"
                aria-label={`Remove filter ${active.label}`}
                onClick={active.onRemove}
              >
                <span aria-hidden="true">×</span>
              </button>
            </span>
          ))}
          {onClearAll ? (
            <button
              type="button"
              className="adm-active-tokens__clear"
              onClick={() => {
                if (search?.resetEpoch === undefined) setSearchReset((current) => current + 1);
                onClearAll();
              }}
            >
              Clear all
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SearchControl({
  search,
  label,
}: {
  search: NonNullable<PageToolbarProps["search"]>;
  label?: string;
}) {
  const searchId = useId();
  const [draft, setDraft] = useState({
    resetEpoch: search.resetEpoch,
    source: search.value,
    value: search.value,
    committed: [] as readonly string[],
  });
  if (draft.resetEpoch !== search.resetEpoch) {
    const remaining =
      draft.source !== search.value
        ? (() => {
            const committedIndex = draft.committed.findIndex(
              (committed) => committed.trim() === search.value.trim(),
            );
            return committedIndex >= 0 ? draft.committed.slice(committedIndex + 1) : [];
          })()
        : draft.committed;
    const latestPending = remaining.at(-1) ?? search.value;
    setDraft({
      resetEpoch: search.resetEpoch,
      source: search.value,
      value: "",
      committed: latestPending.trim() ? [...remaining, ""] : remaining,
    });
  } else if (draft.source !== search.value) {
    const committedIndex = draft.committed.findIndex(
      (committed) => committed.trim() === search.value.trim(),
    );
    setDraft({
      resetEpoch: search.resetEpoch,
      source: search.value,
      value:
        committedIndex >= 0 && draft.value.trim() !== search.value.trim()
          ? draft.value
          : search.value,
      committed: committedIndex >= 0 ? draft.committed.slice(committedIndex + 1) : [],
    });
  }
  const value = draft.value;
  const delay = search.debounceMs ?? 0;
  const onChange = search.onChange;
  const latestCommitted = draft.committed.at(-1) ?? search.value;
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    const onPopState = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setDraft((current) =>
        current.value === current.source && current.committed.length === 0
          ? current
          : {
              resetEpoch: current.resetEpoch,
              source: current.source,
              value: current.source,
              committed: [],
            },
      );
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    if (!delay || value.trim() === latestCommitted.trim()) return;
    const timer = window.setTimeout(() => {
      timerRef.current = null;
      setDraft((current) => ({ ...current, committed: [...current.committed, value] }));
      onChange(value);
    }, delay);
    timerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (timerRef.current === timer) timerRef.current = null;
    };
  }, [delay, value, latestCommitted, onChange]);
  return (
    <div
      className="adm-page-toolbar__search"
      role="search"
      aria-label={label ?? search.label}
      {...(search.tourTarget ? { "data-tour": search.tourTarget } : {})}
    >
      <label className="admin-kit-sr-only" htmlFor={searchId}>
        {search.label}
      </label>
      <svg
        viewBox="0 0 16 16"
        width="16"
        height="16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <circle cx="7" cy="7" r="4.5" />
        <path d="M10.5 10.5L14 14" />
      </svg>
      <input
        id={searchId}
        type="search"
        className="adm-page-toolbar__input"
        placeholder={search.placeholder}
        maxLength={search.maxLength}
        value={delay ? value : search.value}
        onChange={(event) => {
          const next = event.target.value;
          if (delay) setDraft((current) => ({ ...current, source: search.value, value: next }));
          else search.onChange(next);
        }}
      />
    </div>
  );
}
