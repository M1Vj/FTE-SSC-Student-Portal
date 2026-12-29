"use client";

import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";

import { PublicImageUpload, useImageUploads } from "../public-image-upload";
import Image from "next/image";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { AdminEvent } from "@/domain/events";
import type { AdminTerm } from "@/domain/terms";
import { isEventImageSource } from "@/domain/events";
import { parseCreateEvent, parseEventPatch } from "@/server/admin/validation";
import {
  createEventAction,
  updateEventAction,
  setEventPublishedAction,
  loadEventAction,
} from "@/server/admin/actions/events";
import { loadEntityHistoryPageAction } from "@/server/admin/actions/history";
import {
  Button,
  DateField,
  DialogStack,
  ErrorSummary,
  FormGrid,
  HelpTip,
  HistoryButton,
  HistoryView,
  ReviewCorrection,
  SelectField,
  StatusChip,
  Surface,
  TextareaField,
  TextField,
  useDialogStack,
  usePageTitle,
  useToast,
  useUnsavedChangesGuard,
  isReasonValid,
} from "@/components/admin/ui";
import { EditorReadOnlyValue, EditorSection } from "@/components/admin/projects/editor/section";
import { EditorToolbar } from "@/components/admin/projects/editor/editor-toolbar";
import { jumpToEditorSection, SectionNav } from "@/components/admin/projects/editor/section-nav";
import { formatAdminDate } from "../shared/format-date";
import {
  UNKNOWN_CREATE_MUTATION_APPLIED_MESSAGE,
  UNKNOWN_CREATE_NETWORK_MESSAGE,
  UNKNOWN_PUBLISH_NETWORK_MESSAGE,
  UNKNOWN_RELOAD_NETWORK_MESSAGE,
  UNKNOWN_UPDATE_NETWORK_MESSAGE,
  applyEventTitleChange,
  clearEventFieldErrors,
  consumeCreatedEventNotice,
  describeEventCorrectionChanges,
  draftFor,
  eventCorrectionBannerCopy,
  eventCorrectionDialogDescription,
  eventDateHint,
  eventFieldId,
  eventFieldLabel,
  eventLockNoticeCopy,
  eventPublicHref,
  eventPublishStatusCopy,
  eventPublishToastCopy,
  eventReconciliationHref,
  eventUnpublishImpactCopy,
  eventVersionKey,
  inferServerFieldErrors,
  isNextRedirectError,
  isUnknownMutationResult,
  needsEventReload,
  patchEventImageByKey,
  payloadFor,
  reconcileIncomingEvent,
  rememberCreatedEventNotice,
  removeEventImageByKey,
  reorderEventImages,
  validateEventDraft,
  type EventDraft,
  type EventRecoveryState,
  type ImageDraft,
} from "./event-editor-helpers";

const sections = [
  { id: "evt-section-basics", label: "Basics" },
  { id: "evt-section-story", label: "Story" },
  { id: "evt-section-images", label: "Images" },
  { id: "evt-section-publish", label: "Publish" },
];
const eventsParent = { label: "Events", href: "/admin/events" };
const RELOAD_BEFORE_RETRY_MESSAGE = "Reload the latest saved event before saving again.";
const RELOAD_BEFORE_PUBLISH_MESSAGE = "Reload the latest saved event before changing publication.";
const DESTRUCTIVE_DIALOG_IDS = new Set([
  "discard",
  "incoming",
  "reload",
  "remove-block",
  "remove-image",
  "unpublish",
]);

class UserActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserActionError";
  }
}

function asForm(payload: Record<string, unknown>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(payload))
    form.set(key, typeof value === "string" ? value : JSON.stringify(value));
  return form;
}

function ReasonForm({
  onSave,
  onPendingChange,
  onValidChange,
}: {
  onSave: (reason: string) => Promise<void>;
  onPendingChange: (pending: boolean) => void;
  onValidChange: (valid: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  useUnsavedChangesGuard(reason.trim().length > 0);
  useEffect(() => {
    onValidChange(isReasonValid(reason));
    return () => onValidChange(false);
  }, [onValidChange, reason]);
  return (
    <form
      id="event-reason-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (inFlight.current || !isReasonValid(reason)) return;
        inFlight.current = true;
        setPending(true);
        onPendingChange(true);
        setError("");
        try {
          await onSave(reason.trim());
        } catch (error) {
          if (isNextRedirectError(error)) throw error;
          setError(
            error instanceof UserActionError ? error.message : UNKNOWN_PUBLISH_NETWORK_MESSAGE,
          );
        } finally {
          inFlight.current = false;
          setPending(false);
          onPendingChange(false);
        }
      }}
    >
      <TextareaField
        id="evt-reason"
        label="Reason"
        helpId="events.publish"
        hint="Write 10 to 500 characters. Saved in history with your name."
        required
        maxLength={500}
        rows={4}
        value={reason}
        disabled={pending}
        onChange={(event) => {
          setReason(event.target.value);
          if (error) setError("");
        }}
        error={error || undefined}
      />
    </form>
  );
}

export function EventEditorClient({
  event,
  terms,
  currentTermId,
  allowCorrections,
}: {
  event: AdminEvent | null;
  terms: readonly AdminTerm[];
  currentTermId: string;
  allowCorrections: boolean;
}) {
  const router = useRouter();
  const notify = useToast();
  const uploads = useImageUploads();
  const [saved, setSaved] = useState(event);
  const [baseline, setBaseline] = useState(() => draftFor(event, currentTermId));
  const [draft, setDraft] = useState(baseline);
  const [correcting, setCorrecting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [recovery, setRecovery] = useState<EventRecoveryState | null>(null);
  const [incomingEvent, setIncomingEvent] = useState<AdminEvent | null>(null);
  const [reloadDialogError, setReloadDialogError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const [uploadResetNonce, setUploadResetNonce] = useState(0);
  const [imageUploadResetNonces, setImageUploadResetNonces] = useState<Record<string, number>>({});
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const recoveryRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const pendingNotice = consumeCreatedEventNotice(event?.id);
      if (pendingNotice) setSaveNotice(pendingNotice);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [event?.id]);
  const [transitionPending, startTransition] = useTransition();
  const pending = transitionPending || uploads.uploading;
  const [dialogPending, setDialogPending] = useState(false);
  const [reasonValid, setReasonValid] = useState(false);
  const inFlight = useRef(false);
  const createRetryBlockedRef = useRef(false);
  const updateRetryBlockedRef = useRef(false);
  const stack = useDialogStack();
  const dirty = JSON.stringify(payloadFor(draft)) !== JSON.stringify(payloadFor(baseline));
  const hasActiveReasonDialog = stack.stack.some(
    (view) => view.id === "unpublish" || view.id === "review",
  );
  const hasUnsavedWork = dirty || uploads.uploading || correcting || hasActiveReasonDialog;
  const locked = saved?.published === true && !correcting;
  const createRetryBlocked = !saved && recovery?.kind === "create-unknown" && !recovery.reviewed;
  const reloadRecoveryActive = !!saved && recovery?.kind === "reload";
  const publicationPending = reloadRecoveryActive || !!incomingEvent;
  useEffect(() => {
    createRetryBlockedRef.current = createRetryBlocked;
  }, [createRetryBlocked]);
  useEffect(() => {
    updateRetryBlockedRef.current = reloadRecoveryActive;
  }, [reloadRecoveryActive]);

  const incomingEventKey = eventVersionKey(event);
  const [lastPropKey, setLastPropKey] = useState(incomingEventKey);
  const [supersededPropKey, setSupersededPropKey] = useState(incomingEventKey);

  const applySnapshotState = (next: AdminEvent, fromProp = false) => {
    const synced = draftFor(next, currentTermId);
    setSaved(next);
    setBaseline(synced);
    setDraft(synced);
    setIncomingEvent(null);
    setRecovery(null);
    setErrors({});
    setNotice("");
    setReloadDialogError("");
    setSaveNotice("");
    setCorrecting(false);
    setUploadResetNonce((current) => current + 1);
    setImageUploadResetNonces({});
    setSupersededPropKey(fromProp ? eventVersionKey(next) : eventVersionKey(event));
  };
  const applySnapshot = (next: AdminEvent, fromProp = false) => {
    updateRetryBlockedRef.current = false;
    applySnapshotState(next, fromProp);
  };

  if (incomingEventKey !== lastPropKey) {
    setLastPropKey(incomingEventKey);
    const sync = reconcileIncomingEvent({
      incoming: event,
      saved,
      pendingIncoming: incomingEvent,
      acknowledgedPropKey: supersededPropKey,
      preserveDraft: hasUnsavedWork || reloadRecoveryActive,
    });
    if (sync.action === "adopt") {
      applySnapshotState(sync.event, true);
    } else if (sync.action === "queue") {
      setIncomingEvent(sync.event);
    }
  }

  useUnsavedChangesGuard(dirty || uploads.uploading);
  usePageTitle({
    title: saved?.title ?? "New event",
    parent: eventsParent,
  });

  const eventTerm = terms.find((term) => term.id === (saved?.termId ?? draft.termId));

  const focusElement = (target: HTMLElement | null) => {
    window.requestAnimationFrame(() => {
      if (!target) return;
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
      target.focus({ preventScroll: true });
    });
  };
  const focusField = (field: string) => {
    const id = eventFieldId(field);
    window.requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
      target.focus({ preventScroll: true });
    });
  };
  const focusNotice = () => focusElement(noticeRef.current);
  const focusRecovery = () => focusElement(recoveryRef.current);
  const showReloadRecovery = (message: string) => {
    // Dialog callbacks retain their opening render. Block that version immediately, too.
    updateRetryBlockedRef.current = true;
    setSaveNotice("");
    setRecovery({ kind: "reload", message });
  };

  const updateDraft = (
    updater: (current: EventDraft) => EventDraft,
    clearedFields: readonly string[],
  ) => {
    setDraft(updater);
    setErrors((current) => clearEventFieldErrors(current, clearedFields));
    setNotice("");
    setSaveNotice("");
  };
  const change = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) => {
    updateDraft(
      (current) => ({ ...current, [key]: value }),
      key === "termId" ? ["termId", "date"] : [key],
    );
  };
  const run = (operation: () => Promise<void>) => {
    if (inFlight.current || uploads.isUploading()) return;
    inFlight.current = true;
    startTransition(async () => {
      try {
        await operation();
      } catch (error) {
        if (isNextRedirectError(error)) throw error;
        if (!(error instanceof UserActionError)) {
          setNotice("");
          if (saved) {
            showReloadRecovery(UNKNOWN_UPDATE_NETWORK_MESSAGE);
          } else {
            createRetryBlockedRef.current = true;
            setRecovery({
              kind: "create-unknown",
              message: UNKNOWN_CREATE_NETWORK_MESSAGE,
              attemptedSlug: draft.slug.trim(),
              attemptedTitle: draft.title.trim(),
              attemptedTermId: draft.termId.trim(),
              reviewed: false,
            });
          }
          focusRecovery();
        }
      } finally {
        inFlight.current = false;
      }
    });
  };
  const validateForSubmit = (focusOnError: boolean) => {
    const validationErrors = validateEventDraft(draft, terms, { savedTermId: saved?.termId });
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setNotice("");
      if (focusOnError) focusField(Object.keys(validationErrors)[0]!);
      return null;
    }
    const payload = payloadFor(draft);
    if (saved) {
      const checked = parseEventPatch({
        title: payload.title,
        slug: payload.slug,
        date: payload.date,
        location: payload.location,
        summary: payload.summary,
        article: payload.article,
        images: payload.images,
      });
      if (!checked.ok) {
        setErrors(checked.fieldErrors);
        setNotice("");
        if (focusOnError) {
          const firstField = Object.keys(checked.fieldErrors)[0];
          if (firstField) focusField(firstField);
        }
        return null;
      }
      return { termId: saved.termId, patch: checked.value };
    }
    const checked = parseCreateEvent(payload);
    if (!checked.ok) {
      setErrors(checked.fieldErrors);
      setNotice("");
      if (focusOnError) {
        const firstField = Object.keys(checked.fieldErrors)[0];
        if (firstField) focusField(firstField);
      }
      return null;
    }
    const { termId, ...patch } = checked.value;
    return { termId, patch };
  };
  const save = async (reason?: string) => {
    if (uploads.isUploading()) {
      const message = "Wait for image uploads to finish or cancel them.";
      if (!reason) {
        setNotice(message);
        focusNotice();
      }
      throw new UserActionError(message);
    }
    if (createRetryBlocked || createRetryBlockedRef.current) {
      const message = "Check the Events list and confirm above before retrying.";
      focusRecovery();
      throw new UserActionError(message);
    }
    if (saved && (reloadRecoveryActive || updateRetryBlockedRef.current)) {
      if (!reason) focusRecovery();
      throw new UserActionError(RELOAD_BEFORE_RETRY_MESSAGE);
    }
    const validated = validateForSubmit(!reason);
    if (!validated) {
      throw new UserActionError("Review the event fields.");
    }
    const { termId, patch } = validated;
    let result: Awaited<ReturnType<typeof updateEventAction>>;
    try {
      result = saved
        ? await updateEventAction(
            null,
            asForm({
              ...patch,
              id: saved.id,
              version: saved.updatedAt,
              ...(reason ? { reason } : {}),
            }),
          )
        : await createEventAction(null, asForm({ ...patch, termId }));
    } catch (error) {
      if (isNextRedirectError(error)) throw error;
      setNotice("");
      if (!saved) {
        createRetryBlockedRef.current = true;
        setRecovery({
          kind: "create-unknown",
          message: UNKNOWN_CREATE_NETWORK_MESSAGE,
          attemptedSlug: patch.slug ?? draft.slug.trim(),
          attemptedTitle: patch.title ?? draft.title.trim(),
          attemptedTermId: termId,
          reviewed: false,
        });
        focusRecovery();
        throw new UserActionError(UNKNOWN_CREATE_NETWORK_MESSAGE);
      }
      showReloadRecovery(UNKNOWN_UPDATE_NETWORK_MESSAGE);
      if (!reason) focusRecovery();
      throw new UserActionError(UNKNOWN_UPDATE_NETWORK_MESSAGE);
    }
    if (!result.ok) {
      const fieldErrors = inferServerFieldErrors(result.error, eventTerm);
      setErrors(fieldErrors);
      if (!saved && isUnknownMutationResult(result.error)) {
        const message = result.error.mutationApplied
          ? UNKNOWN_CREATE_MUTATION_APPLIED_MESSAGE
          : UNKNOWN_CREATE_NETWORK_MESSAGE;
        createRetryBlockedRef.current = true;
        setNotice("");
        setRecovery({
          kind: "create-unknown",
          message,
          attemptedSlug: patch.slug ?? draft.slug.trim(),
          attemptedTitle: patch.title ?? draft.title.trim(),
          attemptedTermId: termId,
          reviewed: false,
        });
        focusRecovery();
        throw new UserActionError(message);
      }
      if (saved && needsEventReload(result.error)) {
        setNotice("");
        showReloadRecovery(result.error.message);
        if (!reason) {
          const firstField = Object.keys(fieldErrors)[0];
          if (firstField) focusField(firstField);
          else focusRecovery();
        }
        throw new UserActionError(result.error.message);
      }
      if (!saved) {
        createRetryBlockedRef.current = false;
        setRecovery(null);
      }
      setNotice(result.error.message);
      if (!reason) {
        const firstField = Object.keys(fieldErrors)[0];
        if (firstField) focusField(firstField);
        else focusNotice();
      }
      throw new UserActionError(result.error.message);
    }
    createRetryBlockedRef.current = false;
    applySnapshot(result.data, false);
    stack.reset();
    const message = result.mode === "sandbox" ? "Event saved in test mode" : "Event saved";
    setSaveNotice(message);
    if (!saved) {
      rememberCreatedEventNotice(result.data.id, message);
      router.replace(`/admin/events/${encodeURIComponent(result.data.id)}/edit`);
    } else {
      router.refresh();
    }
  };
  const submit = () => {
    if (uploads.isUploading()) {
      setNotice("Wait for image uploads to finish or cancel them.");
      focusNotice();
      return;
    }
    if (
      createRetryBlocked ||
      createRetryBlockedRef.current ||
      (saved && (reloadRecoveryActive || updateRetryBlockedRef.current))
    ) {
      focusRecovery();
      return;
    }
    if (locked || pending || dialogPending || inFlight.current || stack.current || !dirty) return;
    if (!validateForSubmit(true)) return;
    if (correcting) {
      stack.push({
        id: "review",
        title: "Review event correction",
        description: eventCorrectionDialogDescription(eventTerm),
        body: (
          <ReviewCorrection
            formId="event-correction-review"
            changes={describeEventCorrectionChanges(baseline, draft)}
            onSave={(reason) => save(reason)}
            onPendingChange={setDialogPending}
          />
        ),
      });
    } else {
      run(() => save());
    }
  };
  const publish = async (published: boolean, reason?: string) => {
    if (uploads.isUploading()) {
      const message = "Wait for image uploads to finish or cancel them.";
      if (published) {
        setNotice(message);
        focusNotice();
      }
      throw new UserActionError(message);
    }
    if (!saved) return;
    if (reloadRecoveryActive || updateRetryBlockedRef.current) {
      if (published) focusRecovery();
      throw new UserActionError(RELOAD_BEFORE_PUBLISH_MESSAGE);
    }
    let result: Awaited<ReturnType<typeof setEventPublishedAction>>;
    try {
      result = await setEventPublishedAction(
        null,
        asForm({
          id: saved.id,
          version: saved.updatedAt,
          published: String(published),
          ...(reason ? { reason } : {}),
        }),
      );
    } catch (error) {
      if (isNextRedirectError(error)) throw error;
      setNotice("");
      showReloadRecovery(UNKNOWN_PUBLISH_NETWORK_MESSAGE);
      if (published) focusRecovery();
      throw new UserActionError(UNKNOWN_PUBLISH_NETWORK_MESSAGE);
    }
    if (!result.ok) {
      const fieldErrors = inferServerFieldErrors(result.error, eventTerm);
      setErrors(fieldErrors);
      if (needsEventReload(result.error)) {
        setNotice("");
        showReloadRecovery(result.error.message);
        if (published) {
          const firstField = Object.keys(fieldErrors)[0];
          if (firstField) focusField(firstField);
          else focusRecovery();
        }
      } else {
        setNotice(result.error.message);
        if (published) {
          const firstField = Object.keys(fieldErrors)[0];
          if (firstField) focusField(firstField);
          else focusNotice();
        }
      }
      throw new UserActionError(result.error.message);
    }
    const resultTerm = terms.find((term) => term.id === result.data.termId) ?? eventTerm;
    applySnapshot(result.data, false);
    stack.reset();
    router.refresh();
    notify(eventPublishToastCopy(published, resultTerm, result.mode === "sandbox"), {
      tone: "success",
    });
  };
  const loadHistory = async (cursor?: string | null) => {
    if (!saved) return { events: [], nextCursor: null };
    const result = await loadEntityHistoryPageAction("event", saved.id, 10, cursor ?? undefined);
    if (!result.ok) throw new Error(result.error.message);
    return { events: [...result.data.events], nextCursor: result.data.cursor };
  };
  const isReloadDialog = stack.current?.id === "reload";
  const isIncomingDialog = stack.current?.id === "incoming";
  const closeDialogStack = () => {
    const closingId = stack.current?.id;
    setReloadDialogError("");
    if (stack.depth > 1) {
      stack.pop();
      return;
    }
    stack.reset();
    if (closingId === "unpublish" || closingId === "review") {
      const firstField = Object.keys(errors)[0];
      if (firstField) focusField(firstField);
      else if (recovery) focusRecovery();
      else if (notice) focusNotice();
    }
  };
  const discardFooter = (
    <>
      <Button
        variant="secondary"
        data-dialog-cancel=""
        disabled={pending}
        onClick={() => {
          if (!inFlight.current) closeDialogStack();
        }}
      >
        Keep editing
      </Button>
      <Button
        variant="danger"
        loading={pending}
        onClick={() =>
          run(async () => {
            if (isReloadDialog && saved) {
              setReloadDialogError("");
              let result: Awaited<ReturnType<typeof loadEventAction>>;
              try {
                result = await loadEventAction(saved.id);
              } catch (error) {
                if (isNextRedirectError(error)) throw error;
                setReloadDialogError(UNKNOWN_RELOAD_NETWORK_MESSAGE);
                return;
              }
              if (!result.ok) {
                setReloadDialogError(result.error.message);
                return;
              }
              applySnapshot(result.data, false);
            } else if (isIncomingDialog) {
              if (incomingEvent && !reloadRecoveryActive && !updateRetryBlockedRef.current) {
                applySnapshot(incomingEvent, true);
              }
            } else if (incomingEvent && !reloadRecoveryActive && !updateRetryBlockedRef.current) {
              applySnapshot(incomingEvent, true);
            } else {
              setDraft(baseline);
              setErrors({});
              setNotice("");
              if (!saved) {
                createRetryBlockedRef.current = false;
                setRecovery(null);
              }
              setReloadDialogError("");
              setSaveNotice("");
              setCorrecting(false);
              setUploadResetNonce((current) => current + 1);
              setImageUploadResetNonces({});
            }
            stack.reset();
          })
        }
      >
        {isReloadDialog ? "Reload" : isIncomingDialog ? "Load latest version" : "Discard"}
      </Button>
    </>
  );
  const confirmDiscard = (mode: "discard" | "reload" | "incoming" = "discard") => {
    setReloadDialogError("");
    if (mode === "reload") {
      stack.push({
        id: "reload",
        title: "Reload this event?",
        body: <p>Reloading replaces your draft with the latest saved event.</p>,
      });
      return;
    }
    if (mode === "incoming") {
      stack.push({
        id: "incoming",
        title: "Load the latest saved version?",
        body: (
          <p>Loading the latest version replaces your unsaved draft with the newest saved event.</p>
        ),
      });
      return;
    }
    stack.push({
      id: "discard",
      title: "Discard your changes?",
      body: (
        <p>
          {incomingEvent && !reloadRecoveryActive
            ? "Your unsaved changes will be lost, and the editor will load the latest saved version of this event."
            : "Your unsaved changes will be lost."}
        </p>
      ),
    });
  };
  const patchImage = (
    key: string,
    patch: Partial<ImageDraft>,
    clearedFields: readonly string[] = ["images"],
  ) =>
    updateDraft(
      (current) => ({
        ...current,
        images: patchEventImageByKey(current.images, key, patch),
      }),
      clearedFields,
    );
  const reorder = (index: number, direction: -1 | 1) => {
    updateDraft(
      (current) => ({
        ...current,
        images: reorderEventImages(current.images, index, direction),
      }),
      ["images"],
    );
  };

  const publishDescribedBy =
    [
      saved?.published && !publicationPending ? "evt-unpublish-impact" : undefined,
      publicationPending
        ? "evt-publish-reload"
        : dirty || correcting
          ? "evt-publish-dirty"
          : undefined,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="project-editor evt-editor" data-event-id={saved?.id}>
      {saved?.published ? (
        <p className="evt-editor-identity" aria-hidden="true">
          {draft.title || saved.title}
        </p>
      ) : null}
      <EditorToolbar
        published={saved?.published ?? false}
        publicationPending={publicationPending}
        publicHref={publicationPending ? undefined : eventPublicHref(saved, eventTerm)}
        history={
          saved ? (
            <HistoryButton
              entityKind="event"
              entityId={saved.id}
              load={loadHistory}
              helpId="events.history"
              onOpenHistory={() =>
                stack.push({
                  id: "history",
                  title: "Event history",
                  body: <HistoryView entityKind="event" entityId={saved.id} load={loadHistory} />,
                })
              }
            />
          ) : undefined
        }
      >
        {saved ? (
          <>
            {saved.published && allowCorrections && !correcting ? (
              <Button
                variant="secondary"
                disabled={pending || publicationPending}
                onClick={() => setCorrecting(true)}
              >
                Correct event
              </Button>
            ) : null}
            <PermanentDeleteButton
              target={{ kind: "event", id: saved.id, label: saved.title, version: saved.updatedAt }}
              disabled={dirty || correcting || pending || publicationPending}
              returnHref="/admin/events"
            />
          </>
        ) : null}
      </EditorToolbar>
      {locked && !publicationPending ? (
        <div className="project-editor-lock-notice" role="status">
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="7.5" />
            <path d="M10 9v5M10 6v1" />
          </svg>
          <p>
            {eventLockNoticeCopy(eventTerm)}{" "}
            <a
              href="#evt-section-publish"
              className="evt-jump-publish"
              onClick={(event) => {
                event.preventDefault();
                jumpToEditorSection("evt-section-publish", {
                  focusSection: true,
                  useScrollMargin: true,
                });
              }}
            >
              Go to Publish
            </a>
          </p>
        </div>
      ) : null}
      {incomingEvent ? (
        <div
          className="project-editor-notice project-editor-notice--caution"
          role="status"
          data-incoming-event-version={incomingEvent.updatedAt}
        >
          <p>
            A newer saved version of this event arrived while you were editing. Your draft is
            preserved.
            {reloadRecoveryActive
              ? " Use Reload below to check the latest version."
              : " Load the latest version to review it."}
          </p>
          <div className="evt-inline-actions">
            <Button
              variant="secondary"
              disabled={pending || reloadRecoveryActive}
              onClick={() => {
                if (reloadRecoveryActive || updateRetryBlockedRef.current) {
                  focusRecovery();
                  return;
                }
                if (hasUnsavedWork) confirmDiscard("incoming");
                else applySnapshot(incomingEvent, true);
              }}
            >
              Load latest version
            </Button>
          </div>
        </div>
      ) : null}
      {recovery ? (
        <div
          ref={recoveryRef}
          tabIndex={-1}
          className="project-editor-notice"
          role="alert"
          data-event-recovery={recovery.kind}
        >
          <p>{recovery.message}</p>
          {recovery.kind === "reload" && saved ? (
            <div className="evt-inline-actions">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => confirmDiscard("reload")}
              >
                Reload
              </Button>
            </div>
          ) : null}
          {recovery.kind === "create-unknown" ? (
            <div className="evt-inline-actions">
              <a
                href={eventReconciliationHref({
                  slug: recovery.attemptedSlug || draft.slug,
                  title: recovery.attemptedTitle || draft.title,
                  termId: recovery.attemptedTermId || draft.termId,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="admin-ui-button admin-kit-button admin-ui-button--secondary admin-ui-button--md admin-kit-button--secondary admin-kit-button--md"
              >
                Check Events list (opens in new tab)
              </a>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  minHeight: "44px",
                  color: "var(--adm-ink)",
                }}
              >
                <input
                  type="checkbox"
                  checked={recovery.reviewed}
                  onChange={(event) => {
                    const reviewed = event.target.checked;
                    createRetryBlockedRef.current = !reviewed;
                    setRecovery((current) =>
                      current?.kind === "create-unknown" ? { ...current, reviewed } : current,
                    );
                  }}
                />
                <span>
                  I checked the Events list and confirmed this event was not already created
                </span>
              </label>
            </div>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <p ref={noticeRef} tabIndex={-1} className="project-editor-notice" role="alert">
          {notice}
        </p>
      ) : null}
      <ErrorSummary
        errors={Object.entries(errors).map(([field, message]) => ({
          fieldId: eventFieldId(field),
          label: eventFieldLabel(field),
          message,
        }))}
      />
      {correcting && !publicationPending ? (
        <p className="project-editor-notice project-editor-notice--info" role="status">
          {eventCorrectionBannerCopy(eventTerm)}
        </p>
      ) : null}
      <div role="status" className="evt-save-notice">
        {saveNotice ? <p>{saveNotice}</p> : null}
      </div>
      <form
        className={correcting ? "evt-correction-form" : undefined}
        noValidate
        onFocus={({ target }) => {
          if (
            locked ||
            !(target instanceof HTMLElement) ||
            !target.matches("input, select, textarea, button") ||
            !target.closest(".project-editor-layout")
          )
            return;
          requestAnimationFrame(() => {
            if (document.activeElement === target && target.matches(":focus-visible")) {
              target.scrollIntoView({ block: "nearest", behavior: "instant" });
            }
          });
        }}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {saved ? <input type="hidden" name="version" value={saved.updatedAt} /> : null}
        <div className="project-editor-layout">
          <aside className="project-editor-sidebar">
            <SectionNav
              sections={sections}
              label="Event sections"
              tourTarget=""
              focusSection
              useScrollMargin
            />
          </aside>
          <div className="project-editor-main">
            <Surface label="Event editor">
              <div className="project-editor-section-list">
                <fieldset
                  className="project-editor-fieldset project-editor-public-fields"
                  disabled={locked || transitionPending}
                >
                  <EditorSection id="evt-section-basics" title="Basics" helpId="events.basics">
                    {draft.title && (
                      <p aria-hidden="true" className="project-editor-mobile-title">
                        {draft.title}
                      </p>
                    )}
                    <FormGrid pairs>
                      <TextField
                        id="evt-title"
                        label="Title"
                        helpId="events.title"
                        required
                        maxLength={160}
                        value={draft.title}
                        error={errors.title}
                        onChange={(event) => {
                          const value = event.target.value;
                          const preview = applyEventTitleChange(draft, value, !!saved);
                          updateDraft(
                            (current) => applyEventTitleChange(current, value, !!saved).draft,
                            preview.slugUpdated ? ["title", "slug"] : ["title"],
                          );
                        }}
                      />
                      {locked ? (
                        <EditorReadOnlyValue label="Web address">
                          <span className="evt-readonly-address">/events/{draft.slug}</span>
                        </EditorReadOnlyValue>
                      ) : (
                        <TextField
                          id="evt-slug"
                          label="Web address"
                          className="adm-editor-web-address"
                          prefix="/events/"
                          placeholder="council-assembly"
                          hint="Use lowercase words separated by hyphens."
                          helpId="events.slug"
                          required
                          maxLength={80}
                          autoCapitalize="none"
                          autoComplete="off"
                          spellCheck={false}
                          value={draft.slug}
                          error={errors.slug}
                          aria-describedby={draft.slug ? "evt-address-preview" : undefined}
                          onChange={(event) => change("slug", event.target.value)}
                          preview={
                            draft.slug ? (
                              <span id="evt-address-preview" className="adm-editor-address-preview">
                                /events/{draft.slug}
                              </span>
                            ) : undefined
                          }
                        />
                      )}
                      {locked ? (
                        <EditorReadOnlyValue label="Date">
                          {formatAdminDate(draft.date)}
                        </EditorReadOnlyValue>
                      ) : (
                        <DateField
                          id="evt-date"
                          label="Date"
                          helpId="events.date"
                          required
                          min={eventTerm?.startsOn || undefined}
                          max={eventTerm?.endsOn || undefined}
                          hint={eventDateHint(eventTerm)}
                          value={draft.date}
                          error={errors.date}
                          onChange={(event) => change("date", event.target.value)}
                        />
                      )}
                      <TextField
                        id="evt-location"
                        label="Location"
                        helpId="events.location"
                        required
                        maxLength={200}
                        value={draft.location}
                        error={errors.location}
                        onChange={(event) => change("location", event.target.value)}
                      />
                    </FormGrid>
                    <SelectField
                      id="evt-termId"
                      label="Term"
                      helpId="events.term"
                      required
                      disabled={!!saved}
                      hint={
                        saved
                          ? saved.published
                            ? "Locked once published"
                            : "Locked to this term after creation"
                          : "Choose carefully. The term cannot be changed after creation."
                      }
                      value={draft.termId}
                      error={errors.termId}
                      onChange={(event) => change("termId", event.target.value)}
                    >
                      {terms.length === 0 ? <option value="">No terms available</option> : null}
                      {!saved && !currentTermId && terms.length > 0 ? (
                        <option value="">Choose a term</option>
                      ) : null}
                      {terms.map((term) => (
                        <option key={term.id} value={term.id}>
                          {term.semester} · {term.academicYear}
                          {term.publicationStatus === "archived" ? " (archived)" : ""}
                        </option>
                      ))}
                    </SelectField>
                    {locked ? (
                      <EditorReadOnlyValue label="Summary">{draft.summary}</EditorReadOnlyValue>
                    ) : (
                      <TextareaField
                        id="evt-summary"
                        label="Summary"
                        helpId="events.summary"
                        required
                        maxLength={1000}
                        rows={3}
                        value={draft.summary}
                        error={errors.summary}
                        onChange={(event) => change("summary", event.target.value)}
                      />
                    )}
                  </EditorSection>
                  <EditorSection id="evt-section-story" title="Story" helpId="events.story">
                    <div id="evt-article" tabIndex={-1}>
                      {draft.article.map((block, index) => (
                        <div className="evt-entry" key={block.key}>
                          {locked ? (
                            <>
                              <EditorReadOnlyValue label={`Section ${index + 1} heading`}>
                                {block.heading}
                              </EditorReadOnlyValue>
                              <EditorReadOnlyValue label={`Section ${index + 1} paragraphs`}>
                                {block.paragraphs}
                              </EditorReadOnlyValue>
                            </>
                          ) : (
                            <>
                              <TextField
                                id={`evt-article-${index}-heading`}
                                label={`Section ${index + 1} heading`}
                                helpId="events.heading"
                                maxLength={160}
                                required
                                value={block.heading}
                                error={errors[`article.${index}.heading`]}
                                onChange={(event) => {
                                  const heading = event.target.value;
                                  updateDraft(
                                    (current) => ({
                                      ...current,
                                      article: current.article.map((entry) =>
                                        entry.key === block.key ? { ...entry, heading } : entry,
                                      ),
                                    }),
                                    [`article.${index}.heading`, "article"],
                                  );
                                }}
                              />
                              <TextareaField
                                id={`evt-article-${index}-paragraphs`}
                                label={`Section ${index + 1} paragraphs`}
                                helpId="events.paragraphs"
                                rows={5}
                                required
                                value={block.paragraphs}
                                error={errors[`article.${index}.paragraphs`]}
                                onChange={(event) => {
                                  const paragraphs = event.target.value;
                                  updateDraft(
                                    (current) => ({
                                      ...current,
                                      article: current.article.map((entry) =>
                                        entry.key === block.key ? { ...entry, paragraphs } : entry,
                                      ),
                                    }),
                                    [`article.${index}.paragraphs`, "article"],
                                  );
                                }}
                              />
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  stack.push({
                                    id: "remove-block",
                                    title: "Remove story section?",
                                    body: <p>This section will leave the story when you save.</p>,
                                    footer: (
                                      <>
                                        <Button
                                          variant="secondary"
                                          data-dialog-cancel=""
                                          onClick={() => stack.reset()}
                                        >
                                          Keep section
                                        </Button>
                                        <Button
                                          variant="danger"
                                          onClick={() => {
                                            updateDraft(
                                              (current) => ({
                                                ...current,
                                                article: current.article.filter(
                                                  (entry) => entry.key !== block.key,
                                                ),
                                              }),
                                              ["article"],
                                            );
                                            stack.reset();
                                          }}
                                        >
                                          Remove section
                                        </Button>
                                      </>
                                    ),
                                  })
                                }
                              >
                                Remove section {index + 1}
                              </Button>
                            </>
                          )}
                        </div>
                      ))}
                      {errors.article ? (
                        <p role="alert" className="admin-kit-field__error">
                          {errors.article}
                        </p>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        className="admin-kit-inline-add"
                        disabled={draft.article.length >= 12}
                        onClick={() =>
                          updateDraft(
                            (current) => ({
                              ...current,
                              article: [
                                ...current.article,
                                { key: crypto.randomUUID(), heading: "", paragraphs: "" },
                              ],
                            }),
                            ["article"],
                          )
                        }
                      >
                        Add story section
                      </Button>
                    </div>
                  </EditorSection>
                  <EditorSection id="evt-section-images" title="Images" helpId="events.images">
                    <p className="project-editor-empty">{draft.images.length} of 12 images</p>
                    <div id="evt-images" tabIndex={-1}>
                      {draft.images.map((image, index) => (
                        <div className="evt-entry" key={image.key} data-event-image={index}>
                          <div className="evt-image-heading">
                            <strong>Image {index + 1}</strong>
                            {image.isCover ? <StatusChip tone="info">Cover</StatusChip> : null}
                            <HelpTip id="events.cover" />
                          </div>
                          {isEventImageSource(image.src) && !errors[`images.${index}.src`] ? (
                            <div className="evt-image-preview">
                              <Image
                                src={image.src}
                                alt={image.alt || "Image preview"}
                                width={480}
                                height={320}
                                loading="eager"
                                unoptimized
                              />
                            </div>
                          ) : null}
                          {locked ? (
                            <>
                              <EditorReadOnlyValue label={`Image ${index + 1} alt text`}>
                                {image.alt}
                              </EditorReadOnlyValue>
                              <EditorReadOnlyValue label={`Image ${index + 1} caption`}>
                                {image.caption}
                              </EditorReadOnlyValue>
                            </>
                          ) : (
                            <>
                              <div className="evt-image-upload">
                                <PublicImageUpload
                                  key={`${image.key}-${uploadResetNonce}-${imageUploadResetNonces[image.key] ?? 0}`}
                                  id={`evt-images-${index}-src`}
                                  label={`Image ${index + 1}`}
                                  section="events"
                                  showPreview={false}
                                  value=""
                                  error={errors[`images.${index}.src`]}
                                  onChange={(src) =>
                                    patchImage(image.key, { src }, [
                                      `images.${index}.src`,
                                      "images",
                                    ])
                                  }
                                  onBusyChange={uploads.onBusyChange}
                                />
                                <Button
                                  type="button"
                                  variant="secondary"
                                  disabled={
                                    uploads.uploading ||
                                    !image.src ||
                                    baseline.images.some(
                                      (original) =>
                                        original.key === image.key && original.src === image.src,
                                    )
                                  }
                                  aria-label={`Clear file for image ${index + 1}`}
                                  onClick={() => {
                                    const previous = baseline.images.find(
                                      (original) => original.key === image.key,
                                    );
                                    patchImage(image.key, { src: previous?.src ?? "" }, [
                                      `images.${index}.src`,
                                      "images",
                                    ]);
                                    setImageUploadResetNonces((current) => ({
                                      ...current,
                                      [image.key]: (current[image.key] ?? 0) + 1,
                                    }));
                                    notify("New file cleared from the draft.");
                                  }}
                                >
                                  Clear file
                                </Button>
                              </div>
                              <TextareaField
                                id={`evt-images-${index}-alt`}
                                label={`Image ${index + 1} alt text`}
                                helpId="events.alt"
                                required
                                maxLength={300}
                                rows={2}
                                value={image.alt}
                                error={errors[`images.${index}.alt`]}
                                onChange={(event) =>
                                  patchImage(image.key, { alt: event.target.value }, [
                                    `images.${index}.alt`,
                                    "images",
                                  ])
                                }
                              />
                              <TextField
                                id={`evt-images-${index}-caption`}
                                label={`Image ${index + 1} caption`}
                                helpId="events.caption"
                                maxLength={500}
                                value={image.caption}
                                error={errors[`images.${index}.caption`]}
                                onChange={(event) =>
                                  patchImage(image.key, { caption: event.target.value }, [
                                    `images.${index}.caption`,
                                    "images",
                                  ])
                                }
                              />
                              <div className="evt-inline-actions evt-image-actions">
                                <Button
                                  variant="secondary"
                                  disabled={index === 0}
                                  aria-label={`Move image ${index + 1} up`}
                                  onClick={() => reorder(index, -1)}
                                >
                                  Move up
                                </Button>
                                <Button
                                  variant="secondary"
                                  disabled={index === draft.images.length - 1}
                                  aria-label={`Move image ${index + 1} down`}
                                  onClick={() => reorder(index, 1)}
                                >
                                  Move down
                                </Button>
                                {!image.isCover && (
                                  <Button
                                    variant="secondary"
                                    aria-label={`Set image ${index + 1} as cover`}
                                    onClick={() =>
                                      updateDraft(
                                        (current) => ({
                                          ...current,
                                          images: current.images.map((entry) => ({
                                            ...entry,
                                            isCover: entry.key === image.key,
                                          })),
                                        }),
                                        ["images"],
                                      )
                                    }
                                  >
                                    Set cover
                                  </Button>
                                )}
                                <Button
                                  variant="secondary"
                                  aria-label={`Remove photo entry ${index + 1}`}
                                  onClick={() =>
                                    stack.push({
                                      id: "remove-image",
                                      title: "Remove this image?",
                                      help: "events.remove",
                                      body: (
                                        <p>The photograph will leave this event when you save.</p>
                                      ),
                                      footer: (
                                        <>
                                          <Button
                                            variant="secondary"
                                            data-dialog-cancel=""
                                            onClick={() => stack.reset()}
                                          >
                                            Keep image
                                          </Button>
                                          <Button
                                            variant="danger"
                                            onClick={() => {
                                              updateDraft(
                                                (current) => ({
                                                  ...current,
                                                  images: removeEventImageByKey(
                                                    current.images,
                                                    image.key,
                                                  ),
                                                }),
                                                ["images"],
                                              );
                                              stack.reset();
                                            }}
                                          >
                                            Remove photo entry
                                          </Button>
                                        </>
                                      ),
                                    })
                                  }
                                >
                                  Remove photo entry
                                </Button>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                      {errors.images ? (
                        <p className="admin-kit-field__error" role="alert">
                          {errors.images}
                        </p>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        className="admin-kit-inline-add evt-add-image"
                        disabled={draft.images.length >= 12}
                        onClick={() =>
                          updateDraft(
                            (current) => ({
                              ...current,
                              images: [
                                ...current.images,
                                {
                                  key: crypto.randomUUID(),
                                  src: "",
                                  alt: "",
                                  caption: "",
                                  isCover: current.images.length === 0,
                                },
                              ],
                            }),
                            ["images"],
                          )
                        }
                      >
                        Add image
                      </Button>
                    </div>
                  </EditorSection>
                </fieldset>
                <EditorSection id="evt-section-publish" title="Publish" helpId="events.publish">
                  {saved?.published ? (
                    <p className="evt-editor-identity">{draft.title || saved.title}</p>
                  ) : null}
                  {!publicationPending && (
                    <p className="project-editor-empty" role="status">
                      {eventPublishStatusCopy({ saved, term: eventTerm, correcting })}
                    </p>
                  )}
                  {saved?.published && !publicationPending && (
                    <p id="evt-unpublish-impact" className="evt-unpublish-impact">
                      {eventUnpublishImpactCopy(eventTerm)}
                    </p>
                  )}
                  {saved ? (
                    <Button
                      variant={saved.published ? "danger-ghost" : "secondary"}
                      className={saved.published ? "evt-unpublish-action" : undefined}
                      aria-describedby={publishDescribedBy}
                      disabled={dirty || correcting || pending || publicationPending}
                      onClick={() =>
                        saved.published
                          ? stack.push({
                              id: "unpublish",
                              title: "Unpublish this event",
                              description: eventUnpublishImpactCopy(eventTerm),
                              body: (
                                <ReasonForm
                                  onPendingChange={setDialogPending}
                                  onValidChange={setReasonValid}
                                  onSave={(reason) => publish(false, reason)}
                                />
                              ),
                            })
                          : run(() => publish(true))
                      }
                    >
                      {saved.published ? "Unpublish event" : "Publish event"}
                    </Button>
                  ) : null}
                  {saved && !publicationPending && (dirty || correcting) ? (
                    <p id="evt-publish-dirty" className="project-editor-empty">
                      {dirty
                        ? "Save or discard your changes before changing publication."
                        : "Cancel the correction before changing publication."}
                    </p>
                  ) : null}
                  {publicationPending ? (
                    <p id="evt-publish-reload" className="project-editor-empty">
                      {reloadRecoveryActive
                        ? RELOAD_BEFORE_PUBLISH_MESSAGE
                        : "Load the latest version before changing publication."}
                    </p>
                  ) : null}
                </EditorSection>
              </div>
            </Surface>
            <div className="project-editor-savebar" data-dirty={dirty ? "true" : undefined}>
              {correcting ? (
                <p className="evt-editor-identity" aria-hidden="true">
                  {draft.title || saved?.title}
                </p>
              ) : null}
              <p className="project-editor-savebar__status" role="status">
                {uploads.uploading
                  ? "Uploading image…"
                  : !saved
                    ? "Unsaved draft"
                    : dirty
                      ? "Unsaved changes"
                      : reloadRecoveryActive
                        ? "Reload required"
                        : incomingEvent
                          ? "Newer version available"
                          : "All saved"}
              </p>
              {!locked && (
                <div className="project-editor-savebar__buttons">
                  {(createRetryBlocked ||
                    reloadRecoveryActive ||
                    (!dirty && (correcting || !saved))) && (
                    <p id="evt-save-prerequisite" className="evt-save-prerequisite">
                      {createRetryBlocked
                        ? "Check the Events list and confirm above before retrying."
                        : reloadRecoveryActive
                          ? RELOAD_BEFORE_RETRY_MESSAGE
                          : correcting
                            ? "Edit any field to enable review"
                            : "Edit a field to enable Save draft"}
                    </p>
                  )}
                  <Button
                    variant="secondary"
                    disabled={(!dirty && !correcting) || pending || uploads.uploading}
                    onClick={() => {
                      if (correcting && !dirty) {
                        if (
                          incomingEvent &&
                          !reloadRecoveryActive &&
                          !updateRetryBlockedRef.current
                        ) {
                          applySnapshot(incomingEvent, true);
                        } else {
                          setCorrecting(false);
                          setErrors({});
                          setNotice("");
                        }
                      } else confirmDiscard("discard");
                    }}
                  >
                    {correcting && !dirty ? "Cancel correction" : "Discard"}
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={pending}
                    disabled={
                      !dirty ||
                      locked ||
                      pending ||
                      uploads.uploading ||
                      createRetryBlocked ||
                      reloadRecoveryActive
                    }
                    aria-describedby={
                      createRetryBlocked ||
                      reloadRecoveryActive ||
                      (!dirty && (correcting || !saved))
                        ? "evt-save-prerequisite"
                        : undefined
                    }
                  >
                    {correcting
                      ? "Review correction"
                      : saved
                        ? "Save changes"
                        : recovery?.kind === "create-unknown"
                          ? "Retry save draft"
                          : "Save draft"}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </form>
      <DialogStack
        open={!!stack.current}
        initialFocus={
          stack.current && DESTRUCTIVE_DIALOG_IDS.has(stack.current.id) ? "cancel" : "title"
        }
        onOpenChange={(open) => {
          if (!open && !pending && !dialogPending && !inFlight.current) closeDialogStack();
        }}
        stack={{
          ...stack,
          current:
            stack.current && ["reload", "discard", "incoming"].includes(stack.current.id)
              ? {
                  ...stack.current,
                  body:
                    stack.current.id === "reload" ? (
                      <>
                        <p>Reloading replaces your draft with the latest saved event.</p>
                        {reloadDialogError ? (
                          <p role="alert" className="admin-kit-field__error">
                            {reloadDialogError}
                          </p>
                        ) : null}
                      </>
                    ) : (
                      stack.current.body
                    ),
                  footer: discardFooter,
                }
              : stack.current && ["unpublish", "review"].includes(stack.current.id)
                ? {
                    ...stack.current,
                    headerExtra:
                      saved && recovery?.kind === "reload" ? (
                        <div
                          className="project-editor-notice project-editor-notice--info"
                          role="status"
                        >
                          <p>
                            Reload to review the latest saved event. Choosing Keep editing returns
                            here with your reason.
                          </p>
                          <div className="evt-inline-actions">
                            <Button
                              variant="secondary"
                              disabled={pending || dialogPending}
                              onClick={() => confirmDiscard("reload")}
                            >
                              Reload
                            </Button>
                          </div>
                        </div>
                      ) : incomingEvent ? (
                        <p className="project-editor-notice" role="alert">
                          A newer version arrived. Copy your reason before canceling, then load the
                          latest version.
                        </p>
                      ) : undefined,
                    footer: (
                      <>
                        <Button
                          variant="secondary"
                          data-dialog-cancel=""
                          disabled={dialogPending}
                          onClick={closeDialogStack}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          form={
                            stack.current.id === "review"
                              ? "event-correction-review"
                              : "event-reason-form"
                          }
                          variant="primary"
                          loading={dialogPending}
                          disabled={
                            publicationPending || (stack.current.id !== "review" && !reasonValid)
                          }
                          data-testid={
                            stack.current.id === "review" ? "kit-correction-save" : undefined
                          }
                        >
                          {stack.current.id === "unpublish" ? "Unpublish event" : "Save correction"}
                        </Button>
                      </>
                    ),
                  }
                : stack.current,
        }}
        size="md"
      />
    </div>
  );
}
