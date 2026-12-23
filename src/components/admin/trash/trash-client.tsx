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
  prepareEmptyTrashAction,
  purgeTrashAction,
  restoreTrashAction,
} from "@/server/admin/actions/trash";
import type {
  TrashEmptyConfirmation,
  TrashItem,
  TrashRestoreResult,
} from "@/server/admin/trash-types";
import {
  expiryLabel,
  isRestorable,
  kindLabel,
  matchesTrashQuery,
  restoreSummary,
  trashMeta,
} from "./trash-helpers";
import styles from "./trash.module.css";

type Pending =
  { type: "restore"; item: TrashItem } | { type: "purge"; item: TrashItem } | { type: "empty" };

const EMPTY_WORD = "EMPTY";

function restoreNotice(label: string, data: TrashRestoreResult) {
  const notes = [
    data.skippedLinks.length
      ? "Some links changed after the delete and were left as they are."
      : null,
    data.unavailableFiles
      ? `${data.unavailableFiles === 1 ? "1 file is" : `${data.unavailableFiles} files are`} no longer available.`
      : null,
    data.storageCleanupIncomplete ? "Some files are still being moved back." : null,
  ].filter(Boolean);
  return { message: [`“${label}” restored.`, ...notes].join(" "), warn: notes.length > 0 };
}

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
  const restorable = now === null || isRestorable(item, now);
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

  const ready = isEmpty
    ? !preparing &&
      confirmation !== null &&
      confirmation.confirmationId !== null &&
      confirmation.itemCount > 0 &&
      !conflictNeedsRefresh &&
      typed === EMPTY_WORD
    : expected === null || typed === expected;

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
        if (!result.ok) throw new Error(result.error.message);
        onDone([pending.item.id], restoreNotice(label, result.data));
      } else if (pending.type === "purge") {
        const result = await purgeTrashAction(pending.item.id);
        if (!result.ok) throw new Error(result.error.message);
        onDone([pending.item.id], { message: `“${expected}” deleted forever.`, warn: false });
      } else {
        if (!confirmation?.confirmationId) return;
        const result = await emptyTrashAction(confirmation.confirmationId);
        if (!result.ok) {
          setError(result.error.message);
          if (
            result.error.code === "conflict" ||
            result.error.code === "not_found" ||
            result.error.code === "invalid_input"
          ) {
            setTyped("");
            setConflictNeedsRefresh(true);
            onRefresh();
          }
          requestAnimationFrame(() => errorRef.current?.focus());
          return;
        }
        const count = result.data.purgedIds.length;
        onDone(result.data.purgedIds, {
          message: confirmation.hasMore
            ? `${count === 1 ? "1 item was" : `${count} items were`} deleted forever. Remaining items are still in Trash.`
            : `Trash emptied. ${count === 1 ? "1 item was" : `${count} items were`} deleted forever.`,
          warn: false,
        });
      }
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : "That did not go through. Reload Trash and try again.",
      );
      requestAnimationFrame(() => errorRef.current?.focus());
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
            Cancel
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
          {pending.type === "restore" ? (
            <>
              <p>{restoreSummary(pending.item)}</p>
              <p>It goes back where it was, with its history.</p>
            </>
          ) : pending.type === "purge" ? (
            <p>This removes it and its files for good. You can’t undo this.</p>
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
              spellCheck={false}
              value={typed}
              disabled={
                working ||
                preparing ||
                (isEmpty && (!confirmation?.confirmationId || conflictNeedsRefresh))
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

export function TrashClient({ initialItems }: { initialItems: TrashItem[] | null }) {
  usePageTitle({ title: "Trash" });
  const router = useRouter();
  const notify = useToast();
  const now = useNow();
  const [items, setItems] = useState(initialItems);
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState<string[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [dialogKey, setDialogKey] = useState(0);

  const [source, setSource] = useState(initialItems);
  if (source !== initialItems) {
    setSource(initialItems);
    setItems(initialItems);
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
    setItems((list) => (list ?? []).filter((item) => !removed.includes(item.id)));
    setPending(null);
    notify(notice.message, { tone: notice.warn ? "warning" : "success" });
    router.refresh();
  }

  const clearAll = () => {
    setKinds([]);
    setTerms([]);
    setQuery("");
  };

  if (items === null) return <LoadError what="Trash" />;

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
          items.length
            ? [{ label: "Empty Trash", danger: true, onSelect: () => open({ type: "empty" }) }]
            : []
        }
        activeFilters={activeFilters}
        onClearAll={activeFilters.length ? clearAll : undefined}
      />
      <Surface variant="list" label="Deleted items">
        {visible.length ? (
          <ul className={styles.list} role="list">
            {visible.map((item) => (
              <TrashRow
                key={item.id}
                item={item}
                now={now}
                busy={pending !== null}
                onRestore={() => open({ type: "restore", item })}
                onPurge={() => open({ type: "purge", item })}
              />
            ))}
          </ul>
        ) : items.length === 0 ? (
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
            title="Nothing in Trash matches"
            description="Try another search or clear the filters."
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
