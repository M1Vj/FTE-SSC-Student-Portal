"use client";

import { useLayoutEffect, useRef, useState, useTransition, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import type { AdminOfficer } from "@/domain/admin-data";
import {
  Button,
  DialogStack,
  IconButton,
  useDialogStack,
  useUnsavedChangesGuard,
  type DialogStackView,
} from "@/components/admin/ui";
import { reorderOfficersAction } from "@/server/admin/actions/officers";
import type { AdminError } from "@/server/admin/result";

const title = "Arrange public order";

function OrderIcon({ kind }: { kind: "grip" | "up" | "down" }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d={
          kind === "grip"
            ? "M5 6h10M5 10h10M5 14h10"
            : kind === "up"
              ? "m5 12 5-5 5 5"
              : "m5 8 5 5 5-5"
        }
      />
    </svg>
  );
}

export function OfficerOrderDialog({ officers }: { officers: readonly AdminOfficer[] }) {
  const router = useRouter();
  const stack = useDialogStack();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [expected, setExpected] = useState<readonly AdminOfficer[]>([]);
  const [draft, setDraft] = useState<readonly AdminOfficer[]>([]);
  const [error, setError] = useState<AdminError | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [pickup, setPickup] = useState<{ id: string; original: readonly AdminOfficer[] } | null>(
    null,
  );
  const [drag, setDrag] = useState<{ id: string; pointerId: number; index: number } | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const refocus = useRef<HTMLButtonElement | null>(null);
  const dirty = draft.some((officer, index) => officer.id !== expected[index]?.id);
  useUnsavedChangesGuard(open && dirty);

  useLayoutEffect(() => {
    const button = refocus.current;
    refocus.current = null;
    button?.focus();
  }, [draft]);

  function close() {
    setOpen(false);
    setPickup(null);
    setDrag(null);
    stack.reset();
  }

  function cancelPickup() {
    if (!pickup) return;
    setDraft(pickup.original);
    setPickup(null);
    setAnnouncement("Move canceled.");
  }

  function requestClose() {
    if (pending) return;
    if (stack.current?.id === "discard") {
      stack.pop();
      return;
    }
    if (dirty) stack.push({ id: "discard", title: "Discard unsaved changes?", body: null });
    else close();
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= draft.length) return;
    const next = [...draft];
    const [officer] = next.splice(from, 1);
    if (!officer) return;
    next.splice(to, 0, officer);
    setDraft(next);
    setAnnouncement(`Moved ${officer.name} to position ${to + 1} of ${next.length}.`);
  }

  function dropIndex(id: string, y: number) {
    const rows = Array.from(listRef.current?.children ?? []).filter(
      (row) => (row as HTMLElement).dataset.officerId !== id,
    );
    const before = rows.findIndex((row) => {
      const rect = row.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    return before < 0 ? rows.length : before;
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, id: string, index: number) {
    if (!event.isPrimary || event.button !== 0 || drag || pickup || pending) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ id, pointerId: event.pointerId, index });
  }

  function trackDrag(event: PointerEvent<HTMLButtonElement>) {
    if (drag?.pointerId !== event.pointerId) return;
    const index = dropIndex(drag.id, event.clientY);
    if (drag.index !== index) setDrag({ ...drag, index });
  }

  function finishDrag(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (drag?.pointerId !== event.pointerId) return;
    move(from, dropIndex(drag.id, event.clientY));
    setDrag(null);
  }

  function save() {
    if (!dirty || pending || pickup || drag || error?.code === "conflict") return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await reorderOfficersAction(
          expected.map(({ id }) => id),
          draft.map(({ id }) => id),
        );
        if (result.ok) {
          close();
          router.refresh();
        } else setError(result.error);
      } catch {
        setError({
          code: "upstream_error",
          message: "Officer order could not be confirmed. Reload before retrying.",
          mutationApplied: true,
        });
      }
    });
  }

  const remaining = drag ? draft.filter(({ id }) => id !== drag.id) : [];
  const views: DialogStackView[] = stack.stack.map((view) =>
    view.id === "discard"
      ? {
          ...view,
          body: "The changes to the public order will be lost.",
          footer: (
            <>
              <Button data-dialog-cancel="" onClick={stack.pop}>
                Keep editing
              </Button>
              <Button variant="danger" onClick={close}>
                Discard changes
              </Button>
            </>
          ),
        }
      : {
          ...view,
          body: (
            <>
              <p className="admin-officer-order-instructions" id="officer-order-instructions">
                Active officers appear on the public page in this order. Drag a handle, use the move
                buttons, or use the arrow keys after pressing Space or Enter on a handle. Press
                either key again to drop.
              </p>
              {error ? (
                <div className="admin-officer-order-error">
                  <p role="alert">{error.message}</p>
                  {error.code === "conflict" || error.mutationApplied ? (
                    <Button
                      onClick={() => {
                        close();
                        startTransition(() => router.refresh());
                      }}
                    >
                      Reload
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <ol
                ref={listRef}
                className="admin-officer-order"
                role="list"
                aria-label="Public officer order"
              >
                {draft.map((officer, index) => (
                  <li
                    key={officer.id}
                    className="admin-officer-order__row"
                    data-officer-id={officer.id}
                    data-former={!officer.active || undefined}
                    data-dragging={drag?.id === officer.id || undefined}
                    data-drop={
                      drag && remaining[drag.index]?.id === officer.id
                        ? "before"
                        : drag &&
                            drag.index === remaining.length &&
                            remaining.at(-1)?.id === officer.id
                          ? "after"
                          : undefined
                    }
                  >
                    <span className="admin-officer-order__rank">{index + 1}</span>
                    <IconButton
                      className="admin-officer-order__handle"
                      label={`Reorder ${officer.name}`}
                      icon={<OrderIcon kind="grip" />}
                      aria-describedby="officer-order-instructions"
                      aria-pressed={pickup?.id === officer.id}
                      disabled={pending || Boolean(pickup && pickup.id !== officer.id)}
                      onPointerDown={(event) => startDrag(event, officer.id, index)}
                      onPointerMove={trackDrag}
                      onPointerUp={(event) => finishDrag(event, index)}
                      onLostPointerCapture={(event) => {
                        if (drag?.pointerId === event.pointerId) setDrag(null);
                      }}
                      onClick={(event) => {
                        if (event.detail !== 0 || drag) return;
                        if (pickup) {
                          setPickup(null);
                        } else {
                          setPickup({ id: officer.id, original: draft });
                          setAnnouncement(
                            `Picked up ${officer.name} at position ${index + 1} of ${draft.length}.`,
                          );
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.repeat && (event.key === "Enter" || event.key === " ")) {
                          event.preventDefault();
                        }
                        if (pickup?.id !== officer.id) return;
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          if (draft !== pickup.original) refocus.current = event.currentTarget;
                          cancelPickup();
                        } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                          event.preventDefault();
                          const next = index + (event.key === "ArrowUp" ? -1 : 1);
                          if (next >= 0 && next < draft.length) {
                            refocus.current = event.currentTarget;
                            move(index, next);
                          }
                        }
                      }}
                    />
                    <div className="admin-officer-order__person">
                      <strong>{officer.name}</strong>
                      <span>{officer.position}</span>
                      {!officer.active ? (
                        <span className="admin-officer-order__hidden">Hidden from public</span>
                      ) : null}
                    </div>
                    <div className="admin-officer-order__buttons">
                      <IconButton
                        className="admin-officer-order__move"
                        label={`Move up: ${officer.name}`}
                        icon={<OrderIcon kind="up" />}
                        disabled={pending || !!pickup || !!drag}
                        aria-disabled={index === 0 || undefined}
                        onClick={() => move(index, index - 1)}
                      />
                      <IconButton
                        className="admin-officer-order__move"
                        label={`Move down: ${officer.name}`}
                        icon={<OrderIcon kind="down" />}
                        disabled={pending || !!pickup || !!drag}
                        aria-disabled={index === draft.length - 1 || undefined}
                        onClick={() => move(index, index + 1)}
                      />
                    </div>
                  </li>
                ))}
              </ol>
              <span aria-live="polite" aria-atomic="true" className="admin-kit-sr-only">
                {announcement}
              </span>
            </>
          ),
          footer: (
            <>
              <Button data-dialog-cancel="" disabled={pending} onClick={requestClose}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                disabled={
                  !dirty ||
                  !!pickup ||
                  !!drag ||
                  error?.code === "conflict" ||
                  error?.mutationApplied
                }
                onClick={save}
              >
                {pending ? "Saving order…" : "Save order"}
              </Button>
            </>
          ),
        },
  );

  return (
    <>
      <Button
        disabled={officers.length < 2 || pending}
        onClick={() => {
          setExpected(officers);
          setDraft(officers);
          setError(null);
          setAnnouncement("");
          stack.reset({ id: "order", title, body: null });
          setOpen(true);
        }}
      >
        {title}
      </Button>
      <DialogStack
        open={open}
        size="md"
        initialFocus={stack.current?.id === "discard" ? "cancel" : "title"}
        onOpenChange={(next) => {
          if (!next) requestClose();
        }}
        stack={{ ...stack, stack: views, current: views.at(-1) ?? null }}
      />
    </>
  );
}
