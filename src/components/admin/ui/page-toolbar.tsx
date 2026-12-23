"use client";

import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type Ref,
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
  download?: boolean;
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
  searchInputRef?: Ref<HTMLInputElement>;
  searchClear?: {
    generation: number;
    pending: boolean;
    preserveDraft: boolean;
    matchFallback: boolean;
    timedOut: boolean;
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
            download={action.download}
            prefetch={action.download ? false : undefined}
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
  searchInputRef,
  searchClear,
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
        {search ? (
          <SearchControl
            key={searchReset}
            search={search}
            label={label}
            inputRef={searchInputRef}
            clear={searchClear}
          />
        ) : null}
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
                      <ButtonLink
                        key={action.label}
                        href={action.href}
                        download={action.download}
                        prefetch={action.download ? false : undefined}
                      >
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
                      download={action.download}
                      prefetch={action.download ? false : undefined}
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
              <span className="adm-active-token__label">{active.label}</span>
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
  inputRef,
  clear,
}: {
  search: NonNullable<PageToolbarProps["search"]>;
  label?: string;
  inputRef?: Ref<HTMLInputElement>;
  clear?: PageToolbarProps["searchClear"];
}) {
  const searchId = useId();
  const clearGeneration = clear?.generation ?? 0;
  const clearing = clear?.pending ?? false;
  const timedOut = clearing && (clear?.timedOut ?? false);
  const [draft, setDraft] = useState({
    resetEpoch: search.resetEpoch,
    source: search.value,
    value: search.value,
    committed: [] as readonly string[],
    clearGeneration,
    clearing: false,
    timedOut: false,
    edited: false,
  });
  if (draft.clearGeneration !== clearGeneration) {
    setDraft({
      resetEpoch: search.resetEpoch,
      source: search.value,
      value: "",
      committed: [],
      clearGeneration,
      clearing,
      timedOut,
      edited: false,
    });
  } else if (draft.resetEpoch !== search.resetEpoch) {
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
      clearGeneration,
      clearing,
      timedOut,
      edited: false,
    });
  } else if (draft.source !== search.value || draft.clearing !== clearing) {
    const endedClear = draft.clearing && !clearing;
    const committedIndex =
      !endedClear || clear?.matchFallback
        ? draft.committed.findIndex((committed) => committed.trim() === search.value.trim())
        : -1;
    const keepClearDraft = endedClear && clear?.preserveDraft && draft.edited;
    setDraft({
      resetEpoch: search.resetEpoch,
      source: search.value,
      value:
        keepClearDraft || (committedIndex >= 0 && draft.value.trim() !== search.value.trim())
          ? draft.value
          : search.value,
      committed: committedIndex >= 0 ? draft.committed.slice(committedIndex + 1) : [],
      clearGeneration,
      clearing,
      timedOut,
      edited: keepClearDraft === true,
    });
  } else if (draft.timedOut !== timedOut) {
    // If Clear stalled untouched, show the query actually filtering the rows.
    setDraft({ ...draft, timedOut, value: draft.edited ? draft.value : search.value });
  }
  const value = draft.value;
  const delay = search.debounceMs ?? 0;
  const waitingForClear = clearing && !timedOut;
  const onChange = search.onChange;
  const latest = draft.committed.at(-1);
  const latestCommitted = latest ?? search.value;
  const committed = clear
    ? latest?.trim() === value.trim()
    : value.trim() === latestCommitted.trim();
  // A post-timeout edit must use the cleared filter target even if it matches
  // the old URL. A newer edit can also supersede an unresolved search.
  const unchanged = clear
    ? timedOut && draft.edited
      ? false
      : value.trim() === search.value.trim() && latest === undefined
    : false;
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
              ...current,
              value: current.source,
              committed: [],
              edited: false,
            },
      );
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    if (waitingForClear || !delay || committed || unchanged) return;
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
  }, [waitingForClear, delay, committed, unchanged, value, onChange]);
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
        ref={inputRef}
        id={searchId}
        type="search"
        className="adm-page-toolbar__input"
        placeholder={search.placeholder}
        maxLength={search.maxLength}
        value={delay ? value : search.value}
        onChange={(event) => {
          const next = event.target.value;
          if (delay) {
            setDraft((current) => ({
              ...current,
              source: search.value,
              value: next,
              edited: true,
            }));
          } else search.onChange(next);
        }}
      />
    </div>
  );
}
