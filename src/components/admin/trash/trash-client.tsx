"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Dialog,
  EmptyState,
  FilterMenu,
  LoadError,
  PageToolbar,
  Popover,
  StatusChip,
  Surface,
  usePageTitle,
  usePopoverClose,
  useToast,
} from "@/components/admin/ui";
import {
  emptyTrashAction,
  listTrash,
  prepareEmptyTrashAction,
  purgeTrashAction,
  restoreTrashAction,
} from "@/server/admin/actions/trash";
import type { TrashEmptyConfirmation, TrashItem } from "@/server/admin/trash-types";
import {
  expiryLabel,
  isRestorable,
  kindLabel,
  matchesTrashQuery,
  restoreNotice,
  restoreSummary,
  trashMeta,
} from "./trash-helpers";
import styles from "./trash.module.css";

type Batch = TrashEmptyConfirmation & { labels: string[] };
type Pending =
  | { type: "restore"; item: TrashItem }
  | { type: "purge"; item: TrashItem }
  | { type: "empty"; items: TrashItem[]; retry?: Batch };

const EMPTY_WORD = "EMPTY";
const PAGE_SIZE = 200;

const manilaTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  dateStyle: "medium",
  timeStyle: "medium",
});

function Deadline({ iso }: { iso: string }) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return <>Time unavailable</>;
  return <time dateTime={iso}>{manilaTime.format(ms)} Manila time</time>;
}

async function reviewBatch(data: TrashEmptyConfirmation, loaded: TrashItem[]): Promise<Batch> {
  const ids = data.itemIds;
  const hasMore = data.totalEligible > ids.length;
  if (
    ids.length !== data.itemCount ||
    ids.length > PAGE_SIZE ||
    new Set(ids).size !== ids.length ||
    (ids.length > 0 &&
      (!data.confirmationId || !data.expiresAt || !Number.isFinite(Date.parse(data.expiresAt)))) ||
    !Number.isInteger(data.totalEligible) ||
    data.totalEligible < ids.length ||
    data.hasMore !== hasMore
  ) {
    throw new Error("Inconsistent batch");
  }
  const index = (items: TrashItem[]) => new Map(items.map((row) => [row.id, row]));
  let rows = index(loaded);
  // Resolve new arrivals by ID. Never assume the visible list matches the batch.
  if (ids.some((id) => !rows.has(id))) rows = index(await listTrash({ limit: PAGE_SIZE }));
  const labels = ids.map((id) => {
    const row = rows.get(id);
    if (!row) throw new Error("Missing batch item");
    return [row.label, kindLabel(row.kind), row.termLabel].filter(Boolean).join(" · ");
  });
  return { ...data, labels };
}

function useNow(items: TrashItem[] | null) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let timer: number;
    function tick() {
      const current = Date.now();
      setNow(current);
      let delay = 60_000;
      for (const item of items ?? []) {
        const remaining = Date.parse(item.expiresAt) - current;
        if (remaining > 0) delay = Math.min(delay, remaining);
      }
      timer = window.setTimeout(tick, delay);
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [items]);
  return now;
}

function RowMenu({ onDelete }: { onDelete: () => void }) {
  const close = usePopoverClose();
  return (
    <div className="adm-more-actions" role="none">
      <button
        type="button"
        role="menuitem"
        className="adm-more-actions__item is-danger"
        onClick={() => {
          close();
          onDelete();
        }}
      >
        Delete forever…
      </button>
    </div>
  );
}

function TrashRow({
  item,
  now,
  busy,
  onRestore,
  onPurge,
}: {
  item: TrashItem;
  now: number | null;
  busy: boolean;
  onRestore: () => void;
  onPurge: () => void;
}) {
  const headingId = useId();
  const expiry = now === null ? null : expiryLabel(item.expiresAt, now);
  const restorable = now !== null && isRestorable(item, now);
  return (
    <li className={styles.row} aria-labelledby={headingId}>
      <div className={styles.main}>
        <h2 id={headingId} className={styles.label}>
          {item.label || kindLabel(item.kind)}
        </h2>
        <p className={styles.meta}>{trashMeta(item)}</p>
        <p className={styles.meta}>
          Restore before <Deadline iso={item.expiresAt} />
        </p>
        {item.reason ? (
          <details className={styles.meta}>
            <summary>Deletion reason</summary>
            <p>{item.reason}</p>
          </details>
        ) : null}
      </div>
      <div className={styles.side}>
        {expiry ? (
          <StatusChip
            tone={
              expiry.tone === "expired" ? "danger" : expiry.tone === "warning" ? "warning" : "muted"
            }
          >
            {expiry.text}
          </StatusChip>
        ) : null}
        <div className={styles.actions}>
          <Button
            variant="secondary"
            className={styles.restore}
            disabled={busy || !restorable}
            aria-describedby={headingId}
            onClick={onRestore}
          >
            Restore
          </Button>
          <Popover
            label={`More actions for ${item.label || kindLabel(item.kind)}`}
            role="menu"
            align="end"
            width={200}
            trigger={
              <Button
                variant="ghost"
                className={styles.more}
                disabled={busy}
                aria-label={`More actions for ${item.label || kindLabel(item.kind)}`}
              >
                <svg
                  viewBox="0 0 20 20"
                  width="20"
                  height="20"
                  aria-hidden="true"
                  fill="currentColor"
                >
                  <circle cx="4.5" cy="10" r="1.5" />
                  <circle cx="10" cy="10" r="1.5" />
                  <circle cx="15.5" cy="10" r="1.5" />
                </svg>
              </Button>
            }
          >
            <RowMenu onDelete={onPurge} />
          </Popover>
        </div>
      </div>
    </li>
  );
}

function TrashDialog({
  pending,
  onRetryChange,
  onClose,
  onRefresh,
  onDone,
}: {
  pending: Pending;
  onRetryChange: (batch: Batch | undefined) => void;
  onClose: () => void;
  onRefresh: () => void;
  onDone: (removedIds: string[], notice: { message: string; warn: boolean }) => void;
}) {
  const fieldId = useId();
  const formId = `${fieldId}-form`;
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [typed, setTyped] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previous = pending.type === "empty" ? pending.retry : undefined;
  const [confirmation, setConfirmation] = useState<Batch | null>(previous ?? null);
  const [retrying, setRetrying] = useState(Boolean(previous));
  const [preparing, setPreparing] = useState(pending.type === "empty" && !previous);
  const [conflictNeedsRefresh, setConflictNeedsRefresh] = useState(false);
  const inFlight = useRef(false);
  const prepareSeq = useRef(0);
  // Router refreshes must never prepare another batch under an open dialog.
  const refreshRef = useRef(onRefresh);
  useEffect(() => {
    refreshRef.current = onRefresh;
  }, [onRefresh]);

  const isEmpty = pending.type === "empty";
  const restore = pending.type === "restore";
  const expected =
    pending.type === "purge"
      ? pending.item.label || kindLabel(pending.item.kind)
      : isEmpty
        ? EMPTY_WORD
        : null;
  const title =
    pending.type === "restore"
      ? `Restore “${pending.item.label || kindLabel(pending.item.kind)}”?`
      : pending.type === "purge"
        ? "Delete forever?"
        : "Empty Trash?";

  const fetchConfirmation = useCallback(
    async (seq: number) => {
      if (pending.type !== "empty") return;
      try {
        const result = await prepareEmptyTrashAction();
        if (seq !== prepareSeq.current) return;
        if (!result.ok) {
          setConfirmation(null);
          setError(result.error.message);
          requestAnimationFrame(() => errorRef.current?.focus());
          return;
        }
        const batch = await reviewBatch(result.data, pending.items);
        if (seq !== prepareSeq.current) return;
        setConfirmation(batch);
        if (result.data.itemCount === 0) refreshRef.current();
      } catch {
        if (seq !== prepareSeq.current) return;
        setConfirmation(null);
        setError("The batch could not be verified. Review the updated list before deleting.");
        requestAnimationFrame(() => errorRef.current?.focus());
      } finally {
        if (seq === prepareSeq.current) setPreparing(false);
      }
    },
    [pending],
  );

  const reloadConfirmation = useCallback(() => {
    const seq = ++prepareSeq.current;
    setPreparing(true);
    setError(null);
    setConflictNeedsRefresh(false);
    setRetrying(false);
    setConfirmation(null);
    setTyped("");
    void fetchConfirmation(seq);
  }, [fetchConfirmation]);

  useEffect(() => {
    if (!isEmpty || previous) return;
    const seq = ++prepareSeq.current;
    void fetchConfirmation(seq);
    return () => {
      prepareSeq.current += 1;
    };
  }, [isEmpty, previous, fetchConfirmation]);

  const ready =
    !conflictNeedsRefresh &&
    (isEmpty
      ? !preparing &&
        confirmation !== null &&
        confirmation.confirmationId !== null &&
        confirmation.itemCount > 0 &&
        typed === EMPTY_WORD
      : expected === null || typed === expected);

  function requireReview(message: string) {
    setTyped("");
    setError(message);
    setConflictNeedsRefresh(true);
    if (isEmpty) {
      setRetrying(false);
      onRetryChange(undefined);
    }
    onRefresh();
    requestAnimationFrame(() => errorRef.current?.focus());
  }

  function retryBatch(batch: Batch, message: string) {
    setTyped("");
    setError(message);
    setRetrying(true);
    onRetryChange(batch);
    requestAnimationFrame(() => errorRef.current?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !ready) return;
    inFlight.current = true;
    setWorking(true);
    setError(null);
    try {
      if (pending.type === "restore") {
        if (!isRestorable(pending.item, Date.now()))
          return requireReview("The restore deadline has passed. Review Trash.");
        const label = pending.item.label || kindLabel(pending.item.kind);
        const result = await restoreTrashAction(pending.item.id);
        if (!result.ok) return requireReview(result.error.message);
        onDone([pending.item.id], restoreNotice(label, result.data));
      } else if (pending.type === "purge") {
        const result = await purgeTrashAction(pending.item.id);
        if (!result.ok) return requireReview(result.error.message);
        onDone([pending.item.id], { message: `“${expected}” deleted forever.`, warn: false });
      } else {
        if (!confirmation?.confirmationId) return;
        // The server can replay a committed receipt after the initial deadline.
        if (!retrying && confirmation.expiresAt && Date.parse(confirmation.expiresAt) <= Date.now())
          return requireReview(
            "This confirmation expired. Review the updated list and confirm again.",
          );
        const result = await emptyTrashAction(confirmation.confirmationId);
        if (!result.ok) {
          if (result.error.code === "upstream_error" || result.error.code === "rate_limited")
            return retryBatch(confirmation, result.error.message);
          return requireReview(result.error.message);
        }
        const count = result.data.purgedIds.length;
        if (
          count !== confirmation.itemCount ||
          !confirmation.itemIds.every((id) => result.data.purgedIds.includes(id))
        )
          return retryBatch(
            confirmation,
            "The receipt did not match this batch. Retry to verify it.",
          );
        onRetryChange(undefined);
        onDone(result.data.purgedIds, {
          message: `${count === 1 ? "1 item was" : `${count} items were`} deleted forever. Only the confirmed batch was affected.`,
          warn: false,
        });
      }
    } catch {
      if (isEmpty && confirmation)
        return retryBatch(
          confirmation,
          "The result could not be confirmed. Retry this batch to check it and finish cleanup.",
        );
      requireReview("The result could not be confirmed. Check Trash before trying again.");
    } finally {
      inFlight.current = false;
      setWorking(false);
    }
  }

  const remainingAfterBatch =
    confirmation && confirmation.hasMore ? confirmation.totalEligible - confirmation.itemCount : 0;
  const showRefreshConfirmation =
    isEmpty && !preparing && !working && (conflictNeedsRefresh || confirmation === null);

  return (
    <Dialog
      open
      title={title}
      truncateTitle={pending.type === "restore"}
      size="sm"
      initialFocus="cancel"
      onOpenChange={(next) => {
        if (!next && !inFlight.current) onClose();
      }}
      footer={
        <>
          <Button variant="secondary" data-dialog-cancel="" disabled={working} onClick={onClose}>
            {conflictNeedsRefresh && !isEmpty ? "Back to Trash" : "Cancel"}
          </Button>
          {showRefreshConfirmation ? (
            <Button variant="secondary" onClick={reloadConfirmation}>
              Review updated list
            </Button>
          ) : null}
          <Button
            type="submit"
            form={formId}
            variant={restore ? "primary" : "danger"}
            loading={working}
            disabled={working || !ready}
          >
            {restore
              ? working
                ? "Restoring…"
                : "Restore"
              : working
                ? "Deleting…"
                : isEmpty
                  ? retrying
                    ? "Retry this batch"
                    : "Empty Trash"
                  : "Delete forever"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="adm-permanent-delete-form"
        onSubmit={submit}
        noValidate
        aria-busy={working || preparing}
      >
        <div className="adm-reason-summary">
          {pending.type === "empty" ? (
            <p>
              Empty Trash covers all terms, including items hidden by search or filters. Each batch
              includes up to 200 of the newest eligible items, even if you haven’t loaded them.
            </p>
          ) : (
            <>
              <p className={styles.label}>{pending.item.label || kindLabel(pending.item.kind)}</p>
              <p className={styles.meta}>{trashMeta(pending.item)}</p>
              <p className={styles.meta}>Item ID {pending.item.rootId}</p>
              <p className={styles.meta}>
                Restore before <Deadline iso={pending.item.expiresAt} />
              </p>
              {pending.item.reason ? (
                <p className={styles.meta}>Reason: {pending.item.reason}</p>
              ) : null}
            </>
          )}
          {pending.type === "restore" ? (
            <>
              <p>{restoreSummary(pending.item)}</p>
              <p>Changed links stay as they are. Some files may no longer be available.</p>
            </>
          ) : pending.type === "purge" ? (
            <p>This permanently deletes the item and its unshared files. You can’t undo this.</p>
          ) : preparing ? (
            <p role="status">Reviewing items in Trash…</p>
          ) : confirmation === null ? (
            <p>Trash could not be reviewed yet.</p>
          ) : confirmation.itemCount === 0 ? (
            <p role="status">No items are eligible for this batch.</p>
          ) : (
            <>
              <p>
                {retrying
                  ? "Retrying checks the original batch and finishes any remaining work. "
                  : ""}
                This permanently deletes {confirmation.itemCount} of {confirmation.totalEligible}{" "}
                eligible
                {confirmation.totalEligible === 1 ? " item" : " items"} and their unshared files.
                You can’t undo this.
                {remainingAfterBatch > 0
                  ? ` This leaves ${remainingAfterBatch} for a separate review.`
                  : ""}
              </p>
              {confirmation.expiresAt ? (
                <p>
                  Initial confirmation expires <Deadline iso={confirmation.expiresAt} />.
                </p>
              ) : null}
              <details className={styles.meta}>
                <summary>Review items in this batch ({confirmation.itemCount})</summary>
                <ol>
                  {confirmation.itemIds.map((id, index) => (
                    <li key={id}>
                      {confirmation.labels[index]} · Trash ID {id}
                    </li>
                  ))}
                </ol>
              </details>
            </>
          )}
        </div>
        {expected !== null && (!isEmpty || confirmation === null || confirmation.itemCount > 0) ? (
          <div className="admin-kit-field">
            <label className="admin-ui-label admin-kit-field__label" htmlFor={fieldId}>
              {isEmpty ? "Type EMPTY to confirm" : "Type the exact name to confirm"}
            </label>
            <code id={`${fieldId}-expected`} className="adm-permanent-delete-name">
              {expected}
            </code>
            <input
              id={fieldId}
              className="admin-kit-field__control"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              disabled={
                working ||
                preparing ||
                conflictNeedsRefresh ||
                (isEmpty && !confirmation?.confirmationId)
              }
              onChange={(event) => setTyped(event.target.value)}
              aria-describedby={`${fieldId}-expected`}
            />
          </div>
        ) : null}
        {error ? (
          <p ref={errorRef} className="admin-kit-field__error" role="alert" tabIndex={-1}>
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

function firstPage(source: TrashItem[] | null) {
  return {
    source,
    items: source,
    restarted: false,
    hasMore: source?.length === PAGE_SIZE,
    loadError: false,
  };
}

export function TrashClient({ initialItems }: { initialItems: TrashItem[] | null }) {
  usePageTitle({ title: "Trash" });
  const router = useRouter();
  const notify = useToast();
  const [list, setList] = useState(() => firstPage(initialItems));
  const { items, hasMore, loadError, restarted } = list;
  const now = useNow(items);
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState<string[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [retry, setRetry] = useState<Batch>();
  const [dialogKey, setDialogKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const loading = useRef(false);

  if (list.source !== initialItems) setList(firstPage(initialItems));

  async function loadMore() {
    if (loading.current || !hasMore || !items || pending) return;
    loading.current = true;
    setLoadingMore(true);
    setList((current) => ({ ...current, loadError: false }));
    try {
      // Include the previous tail in the same read. A shifted boundary means
      // rows may have moved past our offset, so restart before appending.
      const tail = items.at(-1);
      const page = await listTrash({ offset: Math.max(0, items.length - 1), limit: PAGE_SIZE });
      const shifted = tail && page[0]?.id !== tail.id;
      const fresh = shifted ? await listTrash({ offset: 0, limit: PAGE_SIZE }) : null;
      setList((current) => {
        if (current.source !== initialItems) return current;
        if (fresh) return { ...firstPage(fresh), source: initialItems, restarted: true };
        return {
          ...current,
          items: [...(current.items ?? []), ...page.slice(tail ? 1 : 0)],
          restarted: false,
          hasMore: page.length === PAGE_SIZE,
        };
      });
    } catch {
      setList((current) =>
        current.source === initialItems ? { ...current, loadError: true } : current,
      );
    } finally {
      loading.current = false;
      setLoadingMore(false);
    }
  }

  const kindOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items ?? []) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    return [...counts]
      .map(([value, count]) => ({ value, label: kindLabel(value), count }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [items]);
  const termOptions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const item of items ?? []) {
      if (!item.termId) continue;
      const entry = counts.get(item.termId) ?? { label: item.termLabel ?? item.termId, count: 0 };
      entry.count += 1;
      counts.set(item.termId, entry);
    }
    return [...counts].map(([value, { label, count }]) => ({ value, label, count }));
  }, [items]);

  const visible = (items ?? []).filter(
    (item) =>
      matchesTrashQuery(item, query) &&
      (kinds.length === 0 || kinds.includes(item.kind)) &&
      (terms.length === 0 || (item.termId !== null && terms.includes(item.termId))),
  );

  const activeFilters = [
    ...kinds.map((value) => ({
      key: `kind:${value}`,
      label: `Type: ${kindLabel(value)}`,
      onRemove: () => setKinds((list) => list.filter((entry) => entry !== value)),
    })),
    ...terms.map((value) => ({
      key: `term:${value}`,
      label: `Term: ${termOptions.find((option) => option.value === value)?.label ?? value}`,
      onRemove: () => setTerms((list) => list.filter((entry) => entry !== value)),
    })),
    ...(query.trim()
      ? [{ key: "q", label: `Search: “${query.trim()}”`, onRemove: () => setQuery("") }]
      : []),
  ];

  function open(next: Pending) {
    setDialogKey((key) => key + 1);
    setPending(next);
  }

  const refresh = useCallback(() => {
    router.refresh();
  }, [router]);

  function finish(removed: string[], notice: { message: string; warn: boolean }) {
    setList((current) => {
      const items = current.items?.filter((item) => !removed.includes(item.id)) ?? null;
      return { ...current, items };
    });
    setPending(null);
    notify(notice.message, { tone: notice.warn ? "warning" : "success" });
    router.refresh();
  }

  const clearAll = () => {
    setKinds([]);
    setTerms([]);
    setQuery("");
  };

  if (items === null && !pending && !retry) return <LoadError what="Trash" onRetry={refresh} />;

  return (
    <div className={`${styles.page} adm-list-page`}>
      <p className={styles.intro}>
        You can restore items for 7 days. Empty Trash permanently deletes a batch across all terms,
        regardless of search or filters.
      </p>
      {retry && !pending ? (
        <div className={styles.moreItems}>
          <p className={styles.meta} role="status">
            The last batch still needs verification or file cleanup.
          </p>
          <Button
            variant="secondary"
            disabled={loadingMore}
            onClick={() => open({ type: "empty", items: items ?? [], retry })}
          >
            Review last batch
          </Button>
        </div>
      ) : null}
      <PageToolbar
        label="Trash filters"
        search={{
          label: "Search Trash",
          placeholder: "Search Trash",
          value: query,
          debounceMs: 200,
          maxLength: 200,
          onChange: setQuery,
        }}
        filter={
          !items?.length ? undefined : (
            <FilterMenu
              activeCount={kinds.length + terms.length}
              onClear={() => {
                setKinds([]);
                setTerms([]);
              }}
              groups={[
                {
                  id: "kind",
                  label: "Type",
                  type: "checkbox",
                  options: kindOptions,
                  value: kinds,
                  onChange: (value) => setKinds(Array.isArray(value) ? value : [value]),
                },
                ...(termOptions.length
                  ? [
                      {
                        id: "term",
                        label: "Term",
                        type: "checkbox" as const,
                        options: termOptions,
                        value: terms,
                        onChange: (value: string | string[]) =>
                          setTerms(Array.isArray(value) ? value : [value]),
                      },
                    ]
                  : []),
              ]}
            />
          )
        }
        secondaryActions={
          items?.length && !loadingMore && !retry
            ? [
                {
                  label: "Empty Trash",
                  danger: true,
                  onSelect: () => open({ type: "empty", items }),
                },
              ]
            : []
        }
        activeFilters={activeFilters}
        onClearAll={activeFilters.length ? clearAll : undefined}
      />
      {restarted ? (
        <p role="status" className={styles.meta}>
          Trash changed. The list restarted with the newest items.
        </p>
      ) : null}
      {hasMore && items ? (
        <div className={styles.moreItems}>
          <p className={styles.meta} role="status">
            Search and filters cover the {items.length} loaded items. Older items may still be in
            Trash.
          </p>
          {loadError ? <p role="alert">Older items could not be loaded. Try again.</p> : null}
          <Button
            variant="secondary"
            loading={loadingMore}
            disabled={pending !== null}
            onClick={loadMore}
          >
            Load more items
          </Button>
        </div>
      ) : null}
      <Surface variant="list" label="Deleted items">
        {items === null ? (
          <LoadError what="Trash" onRetry={refresh} />
        ) : visible.length ? (
          <ul className={styles.list} role="list">
            {visible.map((item) => (
              <TrashRow
                key={item.id}
                item={item}
                now={now}
                busy={pending !== null || loadingMore}
                onRestore={() => open({ type: "restore", item })}
                onPurge={() => open({ type: "purge", item })}
              />
            ))}
          </ul>
        ) : items.length === 0 && !hasMore ? (
          <EmptyState
            variant="true-empty"
            embedded
            title="Trash is empty"
            description="Deleted items will appear here."
          />
        ) : (
          <EmptyState
            variant="no-matches"
            embedded
            title={hasMore ? "No matches in loaded items" : "Nothing in Trash matches"}
            description={
              hasMore
                ? "Load more items or clear the filters."
                : "Try another search or clear the filters."
            }
          >
            <Button variant="secondary" onClick={clearAll}>
              Clear filters
            </Button>
          </EmptyState>
        )}
      </Surface>
      {pending ? (
        <TrashDialog
          key={dialogKey}
          pending={pending}
          onRetryChange={setRetry}
          onClose={() => setPending(null)}
          onRefresh={refresh}
          onDone={finish}
        />
      ) : null}
    </div>
  );
}
