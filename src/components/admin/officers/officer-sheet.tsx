"use client";

import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AdminMeeting, AdminOfficer } from "@/domain/admin-data";
import { loadEntityHistoryPageAction } from "@/server/admin/actions/history";
import {
  Button,
  DialogStack,
  EmptyState,
  GuardedLink,
  HistoryButton,
  HistoryView,
  StatusChip,
  HelpTip,
  useDialogStack,
  useUnsavedChangesGuard,
  type DialogStackView,
  type HistoryPage,
} from "@/components/admin/ui";
import { OfficerEditorForm, OfficerFormActions } from "./officer-editor-form";
import { OfficerPhoto } from "./officer-photo";
import {
  OfficerStatusButtons,
  OfficerStatusReasonForm,
  type OfficerStatusChange,
} from "./officer-status-controls";
import { attendanceStatusLabel } from "./officers-helpers";
import { formatAdminDate } from "@/components/admin/shared/format-date";

function attendanceTone(status: string): "default" | "success" | "warning" | "info" | "danger" {
  if (status === "Present") return "success";
  if (status === "Late") return "warning";
  if (status === "Excused") return "info";
  if (status === "Absent") return "danger";
  return "default";
}

export function OfficerSheet({
  officer,
  meetings,
  canViewMeetings,
  committees,
  positions,
  lastStatusChange,
  onStatusChange,
  onClose,
}: {
  officer: AdminOfficer | null;
  meetings: readonly AdminMeeting[];
  canViewMeetings: boolean;
  committees: readonly string[];
  positions: readonly string[];
  lastStatusChange: OfficerStatusChange | null;
  onStatusChange: (change: OfficerStatusChange | null, updated?: AdminOfficer) => void;
  onClose: () => void;
}) {
  const stack = useDialogStack({
    id: "detail",
    title: officer?.name ?? "Officer",
    body: null,
  });
  const [savedOfficer, setSavedOfficer] = useState<AdminOfficer | null>(null);
  const [editOfficer, setEditOfficer] = useState<AdminOfficer | null>(null);
  const [editDirty, setEditDirty] = useState(false);
  const [editPending, setEditPending] = useState(false);
  const [editNeedsReview, setEditNeedsReview] = useState(false);
  const [statusReason, setStatusReason] = useState("");
  const [statusPending, setStatusPending] = useState(false);
  const [quickPending, setQuickPending] = useState(false);
  const hasReason = statusReason.trim().length > 0;
  const focusStatusRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusStatusRef.current || statusPending || quickPending) return;
    const label = focusStatusRef.current;
    const frame = requestAnimationFrame(() => {
      const action = document.querySelector<HTMLButtonElement>(
        `[data-status-action="${label}"]:not([disabled])`,
      );
      if (action) {
        focusStatusRef.current = null;
        action.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [lastStatusChange, statusPending, quickPending]);
  useUnsavedChangesGuard(editDirty || hasReason);
  const officerId = officer?.id;
  const loadHistory = useCallback(
    async (cursor?: string | null): Promise<HistoryPage> => {
      if (!officerId) return { events: [], nextCursor: null };
      const result = await loadEntityHistoryPageAction(
        "officer",
        officerId,
        10,
        cursor ?? undefined,
      );
      if (!result.ok) throw new Error(result.error.message);
      return {
        events: result.data.events.map((event) => ({
          id: event.id,
          label: event.label,
          actor: event.actor,
          at: event.at,
          reason: event.reason ?? null,
        })),
        nextCursor: result.data.hasOlder ? result.data.cursor : null,
      };
    },
    [officerId],
  );
  const current = savedOfficer ?? officer;
  if (!current) return null;

  function push(id: string, title: string) {
    stack.push({ id, title, body: null });
  }
  function showDetail() {
    stack.reset({ id: "detail", title: current!.name, body: null });
  }
  function requestClose() {
    if (editPending || statusPending || quickPending) return;
    if (stack.current?.id === "discard") {
      stack.pop();
      return;
    }
    if (viewIsDirty(stack.current?.id) || hasReason) {
      push("discard", "Discard unsaved changes?");
    } else onClose();
  }
  function viewIsDirty(id: string | undefined) {
    if (id === "edit") return editDirty;
    if (id === "status") return statusReason.trim().length > 0;
    return false;
  }
  function requestBack() {
    if (editPending || statusPending) return;
    if (stack.current?.id === "status") {
      stack.pop();
      return;
    }
    // Back leaves the pushed view, so a typed draft would vanish without a
    // decision. Ask first, exactly as the close button does.
    if (viewIsDirty(stack.current?.id)) push("discard", "Discard unsaved changes?");
    else stack.pop();
  }
  function view(id: string): DialogStackView {
    const item = current!;
    if (id === "edit")
      return {
        id,
        title: "Edit " + item.name,
        help: "officers.editor",
        body: (
          <OfficerEditorForm
            officer={editOfficer ?? item}
            committees={committees}
            positions={positions}
            onDirtyChange={setEditDirty}
            onPendingChange={setEditPending}
            onReviewChange={setEditNeedsReview}
            onSaved={(updated) => {
              setSavedOfficer(updated);
              setEditDirty(false);
              showDetail();
            }}
            onClose={() => stack.pop()}
          />
        ),
        footer: (
          <OfficerFormActions
            dirty={editDirty}
            saving={editPending}
            secondary={
              <Button
                type="button"
                variant="secondary"
                data-dialog-cancel=""
                onClick={requestClose}
                disabled={editPending}
              >
                Cancel
              </Button>
            }
          >
            <Button
              type="submit"
              form="officer-editor-form"
              variant="primary"
              loading={editPending}
              disabled={editNeedsReview}
              aria-label="Save changes"
            >
              Save changes
            </Button>
          </OfficerFormActions>
        ),
      };
    if (id === "status")
      return {
        id,
        title: "Mark as former officer?",
        help: "officers.former",
        body: (
          <OfficerStatusReasonForm
            officer={item}
            reason={statusReason}
            onReasonChange={setStatusReason}
            onPendingChange={setStatusPending}
            formId={"officer-status-" + item.id}
            onSubmitted={(updated) => {
              focusStatusRef.current = "undo";
              setSavedOfficer(updated);
              setStatusReason("");
              setStatusPending(false);
              onStatusChange(
                {
                  officerId: updated.id,
                  active: updated.active,
                  canUndo: true,
                },
                updated,
              );
              showDetail();
            }}
          />
        ),
        footer: (
          <OfficerFormActions
            dirty={statusReason.trim().length > 0}
            saving={statusPending}
            secondary={
              <Button
                type="button"
                variant="secondary"
                data-dialog-cancel=""
                disabled={statusPending}
                onClick={requestClose}
              >
                Cancel
              </Button>
            }
          >
            <Button
              type="submit"
              form={"officer-status-" + item.id}
              variant="danger"
              loading={statusPending}
            >
              Mark as former officer
            </Button>
          </OfficerFormActions>
        ),
      };
    if (id === "history")
      return {
        id,
        title: item.name + " history",
        body: <HistoryView entityKind="Officer" entityId={item.id} load={loadHistory} />,
      };
    if (id === "discard") {
      // Back preserves the reason in the sheet. Discarding a separate edit
      // must leave that parked reason intact.
      const discardEdit = editDirty && stack.stack.at(-2)?.id === "edit";
      return {
        id,
        title: "Discard unsaved changes?",
        body: discardEdit
          ? "The officer details you changed will be lost."
          : "Your reason for marking this officer as former will be lost. Their status will stay the same.",
        footer: (
          <div className="admin-kit-form-actions__buttons">
            <Button
              type="button"
              variant="secondary"
              data-dialog-cancel=""
              onClick={() => stack.pop()}
            >
              Keep editing
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                if (discardEdit) setEditDirty(false);
                else setStatusReason("");
                showDetail();
              }}
            >
              Discard changes
            </Button>
          </div>
        ),
      };
    }
    return {
      id: "detail",
      title: item.name,
      history: (
        <>
          <HistoryButton
            entityKind="Officer"
            entityId={item.id}
            load={loadHistory}
            onOpenHistory={() => {
              if (!quickPending) push("history", item.name + " history");
            }}
          />
          <PermanentDeleteButton
            disabled={hasReason || quickPending}
            target={{ kind: "officer", id: item.id, label: item.name, version: item.updatedAt }}
            onDeleted={onClose}
          />
        </>
      ),
      body: (
        <OfficerDetailBody
          officer={item}
          meetings={meetings}
          canViewMeetings={canViewMeetings}
          onPhotoSaved={setSavedOfficer}
          hasReason={hasReason}
        />
      ),
      footer: (
        <div className="admin-officers-sheet-actions">
          <OfficerStatusButtons
            officer={item}
            lastChange={lastStatusChange}
            onPendingChange={setQuickPending}
            onStatusChange={(change, updated) => {
              focusStatusRef.current = updated?.active ? "mark-former" : "undo";
              onStatusChange(change, updated);
              if (updated) setSavedOfficer(updated);
            }}
            onMarkFormer={() => push("status", "Mark as former officer?")}
          />
          <Button
            type="button"
            variant="primary"
            disabled={quickPending}
            onClick={() => {
              setEditOfficer(item);
              push("edit", "Edit " + item.name);
            }}
          >
            Edit
          </Button>
        </div>
      ),
    };
  }
  // Rebuild render props from live state; view identity keeps the draft mounted.
  const views = stack.stack.map((item) => view(item.id));
  return (
    <DialogStack
      open={officer !== null}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      stack={{
        ...stack,
        stack: views,
        current: views.at(-1) ?? null,
        pop: requestBack,
      }}
      size="md"
      // The heading is not editable, so it must not take a focus ring that reads as
      // a text input; the close control is the honest safe landing spot.
      initialFocus={stack.current?.id === "status" ? "cancel" : "close"}
    />
  );
}

function OfficerDetailBody({
  officer,
  meetings,
  canViewMeetings,
  onPhotoSaved,
  hasReason,
}: {
  officer: AdminOfficer;
  meetings: readonly AdminMeeting[];
  canViewMeetings: boolean;
  onPhotoSaved: (officer: AdminOfficer) => void;
  hasReason: boolean;
}) {
  const sortedMeetings = [...meetings].sort((left, right) => right.date.localeCompare(left.date));
  const attendanceRows = sortedMeetings.filter((meeting) =>
    meeting.attendance.some(
      (entry) => entry.officerId === officer.id && entry.status !== "Not recorded",
    ),
  );
  const history = attendanceRows.slice(0, 10);

  return (
    <div className="admin-officers-sheet-content">
      {hasReason ? (
        <p role="status" className="admin-officers-status-lede">
          You have an unsaved reason. Open “Mark as former officer” to finish or discard it before
          deleting this profile.
        </p>
      ) : null}
      <OfficerPhoto officer={officer} onSaved={onPhotoSaved} />
      <section aria-labelledby="officer-details-heading">
        <h3 id="officer-details-heading">Officer details</h3>
        <dl className="admin-detail-list">
          <div>
            <dt>Name</dt>
            <dd>{officer.name}</dd>
          </div>
          <div>
            <dt>Position</dt>
            <dd>{officer.position}</dd>
          </div>
          <div>
            <dt>Committee</dt>
            <dd>{officer.committee}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>
              {officer.email ? (
                <a className="admin-officers-email-link" href={`mailto:${officer.email}`}>
                  {officer.email}
                </a>
              ) : (
                "Not added"
              )}
            </dd>
          </div>
          <div>
            <dt>Office hours</dt>
            <dd>{officer.officeHours || "Not added"}</dd>
          </div>
        </dl>
        {canViewMeetings ? (
          <p className="admin-officers-attendance-link">
            <GuardedLink href="/admin/meetings">Take attendance in Meetings</GuardedLink>
          </p>
        ) : null}
      </section>
      <section aria-labelledby="officer-history-heading">
        <h3 id="officer-history-heading">
          Attendance history <HelpTip id="officers.attendance" />
        </h3>
        {history.length > 0 ? (
          <>
            {sortedMeetings.length > history.length ? (
              <p className="admin-officers-history__note">
                Showing the {history.length} most recent recorded meetings. The attendance
                percentage in the list counts every recorded meeting.
              </p>
            ) : null}
            <ol className="admin-officers-history">
              {history.map((meeting) => {
                const row = meeting.attendance.find((entry) => entry.officerId === officer.id);
                const status = attendanceStatusLabel(row?.status ?? "Not recorded");
                return (
                  <li key={meeting.id}>
                    <time dateTime={meeting.date}>{formatAdminDate(meeting.date)}</time>
                    <span className="admin-officers-history__meeting">{meeting.title}</span>
                    <StatusChip tone={attendanceTone(status)}>{status}</StatusChip>
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <EmptyState
            title="No recorded attendance yet"
            description="Recorded meeting attendance will appear here."
          />
        )}
      </section>
    </div>
  );
}
