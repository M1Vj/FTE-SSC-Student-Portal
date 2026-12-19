"use client";

import { formatAdminDate } from "@/components/admin/shared/format-date";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "./dialogs";
import { HelpTip } from "../help/help-tip";
import { EmptyState } from "./core";

export type HistoryEvent = {
  id: string;
  label: string;
  /**
   * Raw actor identifier (often an account name or an email address). Prefer
   * `actorDisplayName`; this field exists because the server sends both.
   */
  actor: string;
  /** The public-safe actor label. Rendered in preference to `actor`. */
  actorDisplayName?: string;
  at: string;
  reason?: string | null;
};

export type HistoryPage = { events: HistoryEvent[]; nextCursor: string | null; hasOlder?: boolean };

export type HistoryButtonProps = {
  entityKind: string;
  entityId: string;
  /**
   * Loads one page of history. The kit passes the current cursor on "Older
   * events" presses; loaders that ignore it keep returning the first page.
   */
  load: (cursor?: string | null) => Promise<HistoryEvent[] | HistoryPage>;
  onOpenHistory?: () => void;
  /** Optional sibling help, excluded from the History button's name. */
  helpId?: string;
};

function formatManila(at: string): string {
  const time = new Date(at).getTime();
  if (Number.isNaN(time)) return at;
  return formatAdminDate(new Date(time), { time: true });
}

export function HistoryView(props: {
  entityKind: string;
  entityId: string;
  load: (cursor?: string | null) => Promise<HistoryEvent[] | HistoryPage>;
  preamble?: ReactNode;
}) {
  return <HistoryContent key={`${props.entityKind}:${props.entityId}`} {...props} />;
}

function HistoryContent({
  entityKind,
  entityId,
  load,
  preamble,
}: {
  entityKind: string;
  entityId: string;
  load: (cursor?: string | null) => Promise<HistoryEvent[] | HistoryPage>;
  preamble?: ReactNode;
}) {
  const [events, setEvents] = useState<HistoryEvent[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // The full array a cursor-less loader returned, so "Older events" can page
  // through it without re-fetching and re-appending the same first page.
  const allRef = useRef<HistoryEvent[] | null>(null);
  const requestRef = useRef(0);
  // `load` is a fresh closure on every host render. Depending on it would
  // refetch after each render the request itself causes, wiping paged history
  // and looping whenever a parent re-renders. The effect keys on the identity
  // the caller actually means: the entity.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  const applyFirst = (result: HistoryEvent[] | HistoryPage) => {
    if (Array.isArray(result)) {
      allRef.current = result;
      setEvents(result.slice(0, 10));
      setCursor(result.length > 10 ? "older" : null);
    } else {
      allRef.current = null;
      setEvents(result.events);
      setCursor(result.nextCursor);
    }
  };

  useEffect(() => {
    const request = ++requestRef.current;
    let cancelled = false;
    allRef.current = null;
    loadRef
      .current()
      .then((result) => {
        if (cancelled || request !== requestRef.current) return;
        setFailed(false);
        applyFirst(result);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      requestRef.current += 1;
    };
  }, [entityKind, entityId]);

  async function loadOlder() {
    if (loadingMore || !cursor) return;
    const request = requestRef.current;
    setLoadingMore(true);
    setFailed(false);
    try {
      const stored = allRef.current;
      if (stored) {
        const next = stored.slice(0, (events?.length ?? 0) + 10);
        setEvents(next);
        setCursor(next.length < stored.length ? "older" : null);
        return;
      }
      const result = await load(cursor);
      if (request !== requestRef.current) return;
      const page = Array.isArray(result) ? result : result.events;
      setEvents((prev) => {
        const seen = new Set((prev ?? []).map((event) => event.id));
        const fresh = page.filter((event) => {
          if (seen.has(event.id)) return false;
          seen.add(event.id);
          return true;
        });
        return [...(prev ?? []), ...fresh];
      });
      setCursor(Array.isArray(result) ? null : result.nextCursor);
    } catch {
      if (request === requestRef.current) setFailed(true);
    } finally {
      if (request === requestRef.current) setLoadingMore(false);
    }
  }

  if (failed && events === null) {
    return (
      <div className="adm-history">
        <p className="adm-history-list__empty">History is unavailable right now.</p>
        <button
          type="button"
          className="adm-btn adm-btn--secondary"
          onClick={() => {
            const request = requestRef.current;
            setFailed(false);
            setEvents(null);
            allRef.current = null;
            loadRef
              .current()
              .then((result) => {
                if (request !== requestRef.current) return;
                applyFirst(result);
              })
              .catch(() => {
                if (request === requestRef.current) setFailed(true);
              });
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (events === null) return <p className="adm-history-list__empty">Loading history…</p>;

  return (
    <>
      {preamble}
      {events.length === 0 ? (
        <EmptyState embedded variant="true-empty" title="No history yet" />
      ) : (
        <ul className="adm-history-list">
          {events.map((event) => (
            <li key={event.id} className="adm-history-list__event">
              <p className="adm-history-list__action">
                {event.label} by{" "}
                {event.actorDisplayName ||
                  (event.actor.includes("@") ? "an officer" : event.actor) ||
                  "a former officer"}{" "}
                · {formatManila(event.at)}
              </p>
              {event.reason ? <p className="adm-history-list__reason">{event.reason}</p> : null}
            </li>
          ))}
        </ul>
      )}
      {failed ? (
        <div className="adm-history" role="alert">
          <p className="adm-history-list__empty">
            Older history is unavailable right now. Loaded events are still shown.
          </p>
          <button
            type="button"
            className="adm-btn adm-btn--secondary"
            disabled={loadingMore}
            onClick={loadOlder}
          >
            Retry older events
          </button>
        </div>
      ) : cursor ? (
        // A page can come back empty and still carry a cursor, so the paging
        // control must not be hidden by the empty state.
        <button
          type="button"
          className="adm-btn adm-btn--secondary"
          disabled={loadingMore}
          onClick={loadOlder}
        >
          {loadingMore ? "Loading…" : "Older events"}
        </button>
      ) : null}
    </>
  );
}

export function HistoryButton({
  entityKind,
  entityId,
  load,
  onOpenHistory,
  helpId,
}: HistoryButtonProps) {
  const [open, setOpen] = useState(false);
  const openHistory = () => {
    if (onOpenHistory) {
      onOpenHistory();
      return;
    }
    setOpen(true);
  };
  return (
    <>
      <button
        type="button"
        className="adm-history-button"
        aria-label="History"
        onClick={openHistory}
      >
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
          <circle cx="8" cy="8" r="6" />
          <path d="M8 4.5V8l2.5 1.5" />
        </svg>
        <span className="adm-history-button__label">History</span>
      </button>
      {helpId ? <HelpTip id={helpId} /> : null}
      {onOpenHistory ? null : (
        <HistoryDialog
          key={open ? "open" : "closed"}
          open={open}
          onOpenChange={setOpen}
          entityKind={entityKind}
          entityId={entityId}
          load={load}
        />
      )}
    </>
  );
}

export function HistoryDialog({
  open,
  onOpenChange,
  entityKind,
  entityId,
  load,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entityKind: string;
  entityId: string;
  load: (cursor?: string | null) => Promise<HistoryEvent[] | HistoryPage>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="History" size="sm">
      <HistoryView entityKind={entityKind} entityId={entityId} load={load} />
    </Dialog>
  );
}
