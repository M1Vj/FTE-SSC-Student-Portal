"use client";

import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { AdminAttendanceOption, AdminMeeting } from "@/domain/admin-data";
import { loadEntityHistoryPageAction } from "@/server/admin/actions/history";
import {
  Button,
  DialogStack,
  HistoryButton,
  HistoryView,
  Tabs,
  useDialogStack,
} from "@/components/admin/ui";
import { MeetingDetailsForm, MeetingAgendaEditor } from "./meeting-detail-forms";
import { MeetingAttendancePanel } from "./meeting-attendance-panel";
import { meetingMetaLine } from "./meeting-helpers";
import { DocumentList } from "@/components/admin/shared/document-list";

function useSectionState() {
  const [state, setState] = useState<"clean" | "dirty" | "saving">("clean");
  const report = useCallback((dirty: boolean, pending = false) => {
    setState(pending ? "saving" : dirty ? "dirty" : "clean");
  }, []);
  return [state, report] as const;
}

export function MeetingDetailDialog({
  meeting,
  officers,
  allowCorrections,
  onClose,
}: {
  meeting: AdminMeeting;
  officers: readonly AdminAttendanceOption[];
  allowCorrections: boolean;
  onClose: () => void;
}) {
  const stack = useDialogStack();
  const [activeTab, setActiveTab] = useState("details");
  const [documentsOpened, setDocumentsOpened] = useState(false);
  const [view, setView] = useState<"detail" | "history" | "discard">("detail");
  const [actionsHost, setActionsHost] = useState<HTMLDivElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const detailScroll = useRef(0);
  function changeView(next: typeof view) {
    if (next !== "detail") {
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      detailScroll.current =
        document.querySelector(".adm-dialog[open] .adm-dialog__body")?.scrollTop ?? 0;
    }
    setView(next);
  }
  useLayoutEffect(() => {
    const dialog = document.querySelector<HTMLDialogElement>(".adm-dialog[open]");
    const body = dialog?.querySelector<HTMLElement>(".adm-dialog__body");
    if (body) body.scrollTop = view === "detail" ? detailScroll.current : 0;
    const target =
      view === "detail" && returnFocus.current?.isConnected
        ? returnFocus.current
        : dialog?.querySelector<HTMLElement>(view === "discard" ? "[data-dialog-cancel]" : "h2");
    target?.focus({ preventScroll: true });
  }, [view]);
  const [details, trackDetailsDirty] = useSectionState();
  const [agenda, trackAgendaDirty] = useSectionState();
  const [attendance, trackAttendanceDirty] = useSectionState();
  const saving = [details, agenda, attendance].includes("saving");
  const drafts = [
    details === "dirty" && "Details",
    agenda === "dirty" && "Agenda",
    attendance === "dirty" && "Attendance",
  ].filter(Boolean);
  function requestClose() {
    if (saving) return;
    if (drafts.length) changeView("discard");
    else onClose();
  }
  // F3: a save lifts the version into dialog state so Details → Agenda →
  // Attendance never 409s against your own edit in one dialog session. The
  // displayed meeting is DERIVED (never synced in an effect): our own save
  // wins when it is the newer stamp, and a newer server render (Back,
  // router.refresh) wins otherwise. Keying on updatedAt instead would remount
  // the dialog and reset the active tab on every write.
  const [savedMeeting, setSavedMeeting] = useState(meeting);
  // ">=" not ">": our own save wins a same-millisecond stamp, so the next save
  // in this dialog session cannot 409 against the write we just made. A
  // strictly newer server render (Back, router.refresh) still wins.
  const liveMeeting =
    (savedMeeting.updatedAt ?? "") >= (meeting.updatedAt ?? "") ? savedMeeting : meeting;
  // O5: the date line is dropped from the dialog body. The dialog subtitle
  // slot does not exist in kit, and the Details form already shows the date.
  const past = liveMeeting.status === "Held";

  function openHistory() {
    changeView("history");
  }

  const liftVersion = useCallback((updated: AdminMeeting) => {
    setSavedMeeting(updated);
  }, []);

  const historyLoader = useCallback(
    async (cursor?: string | null) => {
      const result = await loadEntityHistoryPageAction(
        "meeting",
        liveMeeting.id,
        10,
        cursor ?? undefined,
      );
      if (!result.ok) throw new Error(result.error.message);
      return {
        events: result.data.events.map((event) => ({
          id: event.id,
          label: event.label,
          actor: event.actorDisplayName || event.actor,
          at: event.at,
          reason: event.reason,
        })),
        nextCursor: result.data.cursor,
      };
    },
    [liveMeeting.id],
  );

  const stamp = liveMeeting.updatedAt ?? "";

  const detailBody = (
    <div className="meetings-detail">
      <p className="meetings-visually-hidden">{meetingMetaLine(liveMeeting)}</p>
      {saving || drafts.length ? (
        <p className="meet-locked-note" role="status">
          {saving
            ? "Saving changes. Wait for the result before closing or deleting this meeting."
            : `Save or discard changes in ${drafts.join(" and ")} before deleting this meeting.`}
        </p>
      ) : null}
      <Tabs
        label="Meeting sections"
        disabled={saving}
        activeId={activeTab}
        onChange={(tab) => {
          setActiveTab(tab);
          if (tab === "documents") setDocumentsOpened(true);
        }}
        items={[
          {
            id: "details",
            label: "Details",
            content: (
              <MeetingDetailsForm
                key={liveMeeting.id}
                meeting={liveMeeting}
                ownSave={liveMeeting === savedMeeting}
                readOnly={past}
                correctionsOn={allowCorrections}
                onCancel={requestClose}
                onDirtyChange={trackDetailsDirty}
                onSaved={liftVersion}
                footerTarget={
                  view === "detail" && activeTab === "details" ? actionsHost : undefined
                }
              />
            ),
          },
          {
            id: "agenda",
            label: "Agenda",
            content: (
              <div>
                {past ? (
                  <p className="meet-locked-note" role="note">
                    This meeting already happened. The agenda stays locked; missing attendance can
                    still be recorded and recorded attendance can be corrected.
                  </p>
                ) : (
                  <MeetingAgendaEditor
                    key={liveMeeting.id}
                    meeting={liveMeeting}
                    ownSave={liveMeeting === savedMeeting}
                    onCancel={requestClose}
                    onDirtyChange={trackAgendaDirty}
                    onSaved={liftVersion}
                    footerTarget={
                      view === "detail" && activeTab === "agenda" ? actionsHost : undefined
                    }
                  />
                )}
              </div>
            ),
          },
          {
            id: "attendance",
            label: "Attendance",
            content: (
              // No max-height wrapper here: capping the whole panel clipped the
              // review step's Save correction button (it lives below 360px).
              // The panel caps its own roster list instead.
              <MeetingAttendancePanel
                key={liveMeeting.id}
                meeting={liveMeeting}
                officers={officers}
                version={stamp}
                correctionAllowed={past && allowCorrections}
                onSaved={liftVersion}
                onDirtyChange={trackAttendanceDirty}
              />
            ),
          },
          {
            id: "documents",
            label: "Documents",
            content: documentsOpened && (
              <DocumentList
                key={liveMeeting.id}
                parent={{ section: "meetings", id: liveMeeting.id }}
                removalLocked={past}
                allowCorrections={allowCorrections}
              />
            ),
          },
        ]}
      />
    </div>
  );

  const views = {
    detail: {
      id: "detail",
      title: liveMeeting.title,
      // K13: History lives in the dialog header before Close (kit
      // DialogStackView.history), not the body.
      history: (
        <>
          <HistoryButton
            entityKind="meeting"
            entityId={liveMeeting.id}
            load={historyLoader}
            onOpenHistory={openHistory}
          />
          <PermanentDeleteButton
            disabled={saving || drafts.length > 0}
            target={{
              kind: "meeting",
              id: liveMeeting.id,
              label: liveMeeting.title,
              version: liveMeeting.updatedAt,
            }}
            onDeleted={onClose}
          />
        </>
      ),
      // Editable forms portal their stateful actions into the kit footer.
      // The fieldsets stay in the retained body, while explicit form IDs
      // connect the footer submit buttons to their own form.
      footer:
        !past && (activeTab === "details" || activeTab === "agenda") ? (
          <div ref={setActionsHost} className="meetings-footer-actions" />
        ) : undefined,
      body: detailBody,
    },
    history: {
      id: "history",
      title: "History",
      body: <HistoryView entityKind="meeting" entityId={liveMeeting.id} load={historyLoader} />,
    },
    discard: {
      id: "discard",
      title: attendance === "dirty" ? "Discard attendance draft?" : "Discard meeting draft?",
      showBack: false,
      body: <p>Closing this meeting will discard your changes in {drafts.join(" and ")}.</p>,
      footer: (
        <div className="meetings-review-actions">
          <Button
            type="button"
            variant="secondary"
            data-dialog-cancel
            onClick={() => changeView("detail")}
          >
            Keep editing
          </Button>
          <Button type="button" variant="danger" disabled={saving} onClick={onClose}>
            Discard draft
          </Button>
        </div>
      ),
    },
  } as const;

  // The kit keeps every stack view mounted and hides the ones that are not
  // current (hidden={view.id !== current.id} in ui/dialogs.tsx), so `current`
  // must be the very entry this list exposes. Overriding only the id left every
  // view hidden and the detail body empty. One stable <Dialog> element is what
  // preserves an unsaved roster or agenda draft across History and discard.
  const liveStack = {
    ...stack,
    current: views[view],
    depth: view === "detail" ? 1 : 2,
    stack: view === "detail" ? [views.detail] : [views.detail, views[view]],
    pop: () => changeView("detail"),
  };

  return (
    <DialogStack
      open
      onOpenChange={(open) => {
        if (!open) {
          if (view !== "detail") changeView("detail");
          else requestClose();
        }
      }}
      stack={liveStack}
      initialFocus={view === "discard" ? "cancel" : "title"}
      size="lg"
    />
  );
}
