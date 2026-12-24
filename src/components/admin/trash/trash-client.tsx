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

type Pending =
  { type: "restore"; item: TrashItem } | { type: "purge"; item: TrashItem } | { type: "empty" };

const EMPTY_WORD = "EMPTY";
const PAGE_SIZE = 200;

function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);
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
        {item.reason ? (
          <p className={styles.reason} title={item.reason}>
            {item.reason}
          </p>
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
  onClose,
  onRefresh,
  onDone,
}: {
  pending: Pending;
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
  const [confirmation, setConfirmation] = useState<TrashEmptyConfirmation | null>(null);
  const [preparing, setPreparing] = useState(pending.type === "empty");
  const [conflictNeedsRefresh, setConflictNeedsRefresh] = useState(false);
  const inFlight = useRef(false);
  const prepareSeq = useRef(0);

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
      try {
        const result = await prepareEmptyTrashAction();
        if (seq !== prepareSeq.current) return;
        if (!result.ok) {
          setConfirmation(null);
          setError(result.error.message);
          requestAnimationFrame(() => errorRef.current?.focus());
          return;
        }
        setConfirmation(result.data);
        if (result.data.itemCount === 0) onRefresh();
      } catch {
        if (seq !== prepareSeq.current) return;
        setConfirmation(null);
        setError("Trash could not be prepared. Reload and try again.");
        requestAnimationFrame(() => errorRef.current?.focus());
      } finally {
        if (seq === prepareSeq.current) setPreparing(false);
      }
    },
    [onRefresh],
  );

  const reloadConfirmation = useCallback(() => {
    const seq = ++prepareSeq.current;
    setPreparing(true);
    setError(null);
    setConflictNeedsRefresh(false);
    setTyped("");
    void fetchConfirmation(seq);
  }, [fetchConfirmation]);

  useEffect(() => {
    if (!isEmpty) return;
    const seq = ++prepareSeq.current;
    void fetchConfirmation(seq);
    return () => {
      prepareSeq.current += 1;
    };
  }, [isEmpty, fetchConfirmation]);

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
    onRefresh();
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
        const result = await emptyTrashAction(confirmation.confirmationId);
        if (!result.ok) return requireReview(result.error.message);
        const count = result.data.purgedIds.length;
        onDone(result.data.purgedIds, {
          message: confirmation.hasMore
            ? `${count === 1 ? "1 item was" : `${count} items were`} deleted forever. Remaining items are still in Trash.`
            : `Trash emptied. ${count === 1 ? "1 item was" : `${count} items were`} deleted forever.`,
          warn: false,
        });
      }
    } catch {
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
                  ? "Empty Trash"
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
              Empty Trash applies across all terms, including items hidden by search or filters.
            </p>
          ) : (
            <>
              <p className={styles.label}>{pending.item.label || kindLabel(pending.item.kind)}</p>
              <p className={styles.meta}>{trashMeta(pending.item)}</p>
              <p className={styles.meta}>Item ID {pending.item.rootId}</p>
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
            <p>Reviewing items in Trash…</p>
          ) : confirmation === null ? (
            <p>Trash could not be reviewed yet.</p>
          ) : confirmation.itemCount === 0 ? (
            <p>Trash is already empty.</p>
          ) : confirmation.hasMore ? (
            <p>
              The {confirmation.itemCount} items in this batch (of {confirmation.totalEligible} in
              Trash) and their files will be removed for good. The remaining{" "}
              {remainingAfterBatch === 1 ? "1 item" : `${remainingAfterBatch} items`} will stay in
              Trash. You can’t undo this.
            </p>
          ) : (
            <p>
              {confirmation.itemCount === 1
                ? "The 1 item in Trash and its files will be removed for good."
                : `All ${confirmation.itemCount} items in Trash and their files will be removed for good.`}{" "}
              You can’t undo this.
            </p>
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
    offset: source?.length ?? 0,
    hasMore: source?.length === PAGE_SIZE,
    loadError: false,
  };
}

export function TrashClient({ initialItems }: { initialItems: TrashItem[] | null }) {
  usePageTitle({ title: "Trash" });
  const router = useRouter();
  const notify = useToast();
  const now = useNow();
  const [list, setList] = useState(() => firstPage(initialItems));
  const { items, offset, hasMore, loadError } = list;
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState<string[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const loading = useRef(false);

  if (list.source !== initialItems) setList(firstPage(initialItems));

  async function loadMore() {
    if (loading.current || !hasMore || pending) return;
    loading.current = true;
    setLoadingMore(true);
    setList((current) => ({ ...current, loadError: false }));
    try {
      const page = await listTrash({ offset, limit: PAGE_SIZE });
      setList((current) => {
        if (current.source !== initialItems) return current;
        const seen = new Set(current.items?.map((item) => item.id));
        return {
          ...current,
          items: [...(current.items ?? []), ...page.filter((item) => !seen.has(item.id))],
          offset: offset + page.length,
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
      return { ...current, items, offset: items?.length ?? 0 };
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

  if (items === null) return <LoadError what="Trash" onRetry={refresh} />;

  return (
    <div className={`${styles.page} adm-list-page`}>
      <p className={styles.intro}>
        Deleted items stay here for 7 days. After that they are removed for good.
      </p>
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
          items.length === 0 ? undefined : (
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
          items.length && !loadingMore
            ? [{ label: "Empty Trash", danger: true, onSelect: () => open({ type: "empty" }) }]
            : []
        }
        activeFilters={activeFilters}
        onClearAll={activeFilters.length ? clearAll : undefined}
      />
      {hasMore ? (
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
        {visible.length ? (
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
          onClose={() => setPending(null)}
          onRefresh={refresh}
          onDone={finish}
        />
      ) : null}
    </div>
  );
}
