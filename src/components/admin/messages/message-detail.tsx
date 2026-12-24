"use client";

import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";
import { useCallback, useRef, useState, type ReactNode } from "react";
import type { AdminMessage } from "@/domain/admin-data";
import type { MessageStatus } from "@/domain/fixture";
import { addMessageNoteAction, setMessageStatusAction } from "@/server/admin/actions/messages";
import {
  Button,
  DialogStack,
  ErrorSummary,
  HistoryButton,
  HistoryView,
  RadioGroupField,
  TextareaField,
  TextField,
  useDialogStack,
  useToast,
  useUnsavedChangesGuard,
  type ErrorSummaryItem,
  type HistoryPage,
} from "@/components/admin/ui";
import { isReasonValid } from "@/components/admin/ui/reason-dialog";
import {
  MESSAGE_STATUSES,
  canReplyToMessage,
  formatReceived,
  isMessageLocked,
  needsCorrectionReason,
} from "./helpers";

export function MessageStatusSection({
  message,
  value,
  pending,
  allowCorrections,
  canCorrect,
  missingVersion = false,
  onChange,
}: {
  message: AdminMessage;
  value: MessageStatus;
  pending: boolean;
  allowCorrections: boolean;
  canCorrect: boolean;
  missingVersion?: boolean;
  onChange: (next: MessageStatus) => void;
}) {
  const locked =
    missingVersion ||
    isMessageLocked(message.status, allowCorrections) ||
    (message.status === "Resolved" && !canCorrect);
  return (
    <section aria-label="Message status">
      {locked ? (
        <p className="msg-locked">
          {missingVersion
            ? "Reload this message before changing its status."
            : allowCorrections
              ? "Reload this message to check whether it can be reopened."
              : "Enable corrections in Settings to reopen this message."}
        </p>
      ) : null}
      <div className="msg-status-seg">
        <RadioGroupField
          id="message-status"
          name="status"
          label="Status"
          options={MESSAGE_STATUSES.map((status) => ({ value: status, label: status }))}
          value={value}
          disabled={pending || locked}
          onChange={(event) => {
            const next = MESSAGE_STATUSES.find((status) => status === event.currentTarget.value);
            if (next) onChange(next);
          }}
        />
      </div>
    </section>
  );
}

// Native maxLength truncates pasted text in UTF-16 units, while these
// actions validate trimmed Unicode code points. Keep the draft editable.
function fieldLimit(text: string, max: number) {
  const count = Array.from(text.trim()).length;
  return {
    hint: count >= max * 0.8 ? `${count}/${max}` : undefined,
    error: count > max ? `Use at most ${max} characters.` : undefined,
  };
}

export function MessageNotesSection({
  messageId,
  notes,
  stagedCount = 0,
  draft,
  onDraftChange,
  onAddNote,
  pending = false,
}: {
  messageId: string;
  notes: readonly string[];
  stagedCount?: number;
  draft: string;
  onDraftChange: (value: string) => void;
  onAddNote: () => void;
  pending?: boolean;
}) {
  const limit = fieldLimit(draft, 1000);
  return (
    <section aria-labelledby={`notes-${messageId}`}>
      <h3 id={`notes-${messageId}`}>Internal notes</h3>
      {notes.length === 0 ? (
        <p className="msg-notes-empty">No notes yet.</p>
      ) : (
        <ul className="msg-notes" tabIndex={0} aria-labelledby={`notes-${messageId}`}>
          {notes.map((note, index) => (
            <li key={`${messageId}-${index}`} className="msg-note">
              {index >= notes.length - stagedCount && <strong>Unsaved · </strong>}
              {note}
            </li>
          ))}
        </ul>
      )}
      {stagedCount > 0 && (
        <p role="status" className="admin-ui-hint">
          {stagedCount === 1 ? "One unsaved note." : `${stagedCount} unsaved notes.`} Choose Save to
          keep {stagedCount === 1 ? "it" : "them"}.
        </p>
      )}
      <div className="msg-note-form">
        <TextareaField
          id="message-note"
          label="Add an internal note"
          value={draft}
          {...limit}
          onChange={(event) => onDraftChange(event.currentTarget.value)}
          disabled={pending}
        />
        <p className="msg-note-actions">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="admin-kit-inline-add"
            disabled={pending || draft.trim().length === 0 || Boolean(limit.error)}
            onClick={onAddNote}
          >
            Add note
          </Button>
        </p>
      </div>
    </section>
  );
}
function focusAfterRefresh(selector: string) {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return;
  window.requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus());
}
const REPLY_SENT_CONTROL = "#message-reply-sent";
export function useMessageNotes(message: AdminMessage | null) {
  const key = message?.id ?? null;
  /**
   * A content signature, not the array identity: a fresh row arrives on every
   * server render, and only a real change to the notes should be adopted.
   */
  const serverNotes = message?.internalNotes ?? [];
  const signature = JSON.stringify(serverNotes);
  const [state, setState] = useState({ key, server: signature, notes: serverNotes, draft: "" });
  /**
   * Adopting the server list only when its signature changed is what keeps a
   * note written by another officer from staying invisible: before this, the
   * local copy won for the rest of the dialog's life once the row id matched.
   * It also cannot undo a note being written now, because the signature is
   * left alone by `setNotes` and only a genuinely different list overwrites it.
   */
  if (state.key !== key) {
    setState({ key, server: signature, notes: serverNotes, draft: "" });
  } else if (state.server !== signature) {
    setState({ ...state, server: signature, notes: serverNotes });
  }
  return {
    notes: state.key === key ? state.notes : serverNotes,
    setNotes: (update: (current: readonly string[]) => readonly string[]) =>
      setState((current) => ({
        ...current,
        key,
        notes: update(current.key === key ? current.notes : serverNotes),
      })),
    draft: state.key === key ? state.draft : "",
    setDraft: (draft: string) => setState((current) => ({ ...current, key, draft })),
  };
}

export type MessageReplySent = {
  testMode: boolean;
  historyRecorded?: boolean;
  to: string;
  subject: string;
  body: string;
};

function isUnconfirmedWrite(error: { code?: string; mutationApplied?: boolean }): boolean {
  return error.mutationApplied === true || error.code === "upstream_error";
}

const REPLY_UNCONFIRMED =
  "Delivery is unconfirmed. Your draft is still here. Check History before sending again. A missing entry doesn’t rule out delivery.";

function replyError(error: { code?: string; message: string; mutationApplied?: boolean }) {
  return isUnconfirmedWrite(error) ? REPLY_UNCONFIRMED : error.message;
}

export function MessageReplySection({
  message,
  senderEmail,
  subject,
  body,
  onSubjectChange,
  onBodyChange,
  onSent,
  pending: controlledPending,
  error: controlledError,
  sent: controlledSent,
  onSend,
}: {
  message: AdminMessage;
  senderEmail: string;
  subject: string;
  body: string;
  onSubjectChange: (value: string) => void;
  onBodyChange: (value: string) => void;
  onSent: () => void;
  pending?: boolean;
  error?: string | null;
  sent?: MessageReplySent | null;
  onSend?: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [localPending, setLocalPending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSent, setLocalSent] = useState<MessageReplySent | null>(null);
  const busyRef = useRef(false);

  const controlled = onSend !== undefined;
  const pending = controlled ? (controlledPending ?? false) : localPending;
  const error = controlled ? (controlledError ?? null) : localError;
  const sent = controlled ? (controlledSent ?? null) : localSent;

  async function send() {
    if (onSend) {
      await onSend();
      return;
    }
    if (busyRef.current) return;
    const rawSubject = subject;
    const rawBody = body;
    const sentSubject = rawSubject.trim();
    const sentBody = rawBody.trim();
    busyRef.current = true;
    setLocalPending(true);
    setLocalError(null);
    const form = new FormData();
    form.set("id", message.id);
    form.set("subject", rawSubject);
    form.set("body", rawBody);
    let result;
    try {
      const { replyToMessageAction } = await import("@/server/admin/actions/email");
      result = await replyToMessageAction(null, form);
    } catch {
      busyRef.current = false;
      setLocalPending(false);
      setLocalError(REPLY_UNCONFIRMED);
      return;
    }
    busyRef.current = false;
    setLocalPending(false);
    if (result.ok) {
      setLocalSent({
        testMode: result.data.testMode,
        historyRecorded: result.data.historyRecorded,
        to: senderEmail,
        subject: sentSubject,
        body: sentBody,
      });
      toast(result.data.testMode ? "Reply staged in test mode" : "Reply sent", {
        tone: "success",
      });
      onSent();
      focusAfterRefresh(REPLY_SENT_CONTROL);
    } else {
      const description = replyError(result.error);
      setLocalError(description);
      toast(description, { tone: "danger" });
    }
  }

  if (sent) {
    return (
      <div className="msg-reply-sent" id="message-reply-sent" tabIndex={-1} role="status">
        {sent.testMode ? (
          <>
            <p className="msg-reply-sent__title">Test mode: email not sent.</p>
            <dl className="msg-reply-preview">
              <div>
                <dt>To</dt>
                <dd>{sent.to}</dd>
              </div>
              <div>
                <dt>Subject</dt>
                <dd>{sent.subject}</dd>
              </div>
              <div>
                <dt>Message</dt>
                <dd className="msg-detail-text">{sent.body}</dd>
              </div>
            </dl>
          </>
        ) : (
          <p>Reply sent to {sent.to}.</p>
        )}
        {sent.historyRecorded === false ? (
          <p>
            {sent.testMode
              ? "We couldn’t confirm this test reply was added to History."
              : "We couldn’t confirm this reply was added to History. Don’t send it again."}
          </p>
        ) : null}
      </div>
    );
  }

  const errors: ErrorSummaryItem[] = error
    ? [{ fieldId: "message-reply-body", label: "Reply", message: error }]
    : [];
  const subjectLimit = fieldLimit(subject, 120);
  const bodyLimit = fieldLimit(body, 5000);
  return (
    <div className="msg-reply">
      {errors.length > 0 ? (
        <ErrorSummary
          title={
            error === REPLY_UNCONFIRMED ? "Reply delivery unconfirmed" : "Reply could not be sent"
          }
          errors={errors}
        />
      ) : null}
      <TextField id="message-reply-to" label="To" value={senderEmail} readOnly />
      <TextField
        id="message-reply-subject"
        label="Subject"
        value={subject}
        {...subjectLimit}
        required
        readOnly={pending}
        onChange={(event) => {
          if (!pending) onSubjectChange(event.currentTarget.value);
        }}
      />
      <TextareaField
        id="message-reply-body"
        label="Message"
        value={body}
        hint={bodyLimit.hint}
        required
        readOnly={pending}
        onChange={(event) => {
          if (!pending) onBodyChange(event.currentTarget.value);
        }}
        error={bodyLimit.error ?? error ?? undefined}
      />
      <p className="msg-reason-actions">
        <Button
          type="button"
          variant="primary"
          disabled={
            pending ||
            !subject.trim() ||
            !body.trim() ||
            Boolean(subjectLimit.error || bodyLimit.error)
          }
          onClick={() => void send()}
        >
          Send reply
        </Button>
      </p>
      {pending ? (
        <p className="msg-saving" role="status">
          Sending…
        </p>
      ) : null}
    </div>
  );
}

const DETAIL_STUB = { id: "detail", title: "Message", body: null };
export function MessageDetailDialog({
  message,
  open,
  onOpenChange,
  onChanged,
  allowCorrections,
  allowEmailReplies,
  isSuperAdmin,
  senderEmail,
  canCorrectStatus,
  version,
}: {
  message: AdminMessage | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
  allowCorrections: boolean;
  allowEmailReplies: boolean;
  isSuperAdmin: boolean;
  senderEmail: string | null;
  canCorrectStatus: boolean;
  version: string;
}) {
  const notify = useToast();
  const stack = useDialogStack(DETAIL_STUB);
  const notes = useMessageNotes(message);
  const [stagedNotes, setStagedNotes] = useState<string[]>([]);
  const [conflictVersion, setConflictVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState({
    source: version,
    savedStatus: message?.status ?? "New",
    status: message?.status ?? "New",
    stamp: version,
  });
  if (edit.source !== version) {
    const latest = message?.status ?? "New";
    // Never rebase a conflicting selection onto the fresh version. A note-only
    // Save must not silently undo another officer's status change.
    const review =
      edit.status !== edit.savedStatus &&
      (conflictVersion !== null || latest !== edit.savedStatus || !version.trim());
    if (review) {
      setError(
        latest === edit.status
          ? `The current status is already ${latest}.`
          : `The current status is ${latest}. Your selection of ${edit.status} wasn’t applied. Review the status before saving.`,
      );
    }
    setConflictVersion(null);
    setEdit({
      source: version,
      stamp: version,
      savedStatus: latest,
      status: review || edit.status === edit.savedStatus ? latest : edit.status,
    });
  }
  const [reason, setReason] = useState("");
  const [replySubject, setReplySubject] = useState(() => (message ? `Re: ${message.topic}` : ""));
  const [replyBody, setReplyBody] = useState("");
  const [replyState, setReplyState] = useState<{
    key: string | null;
    pending: boolean;
    error: string | null;
    sent: MessageReplySent | null;
  }>({ key: message?.id ?? null, pending: false, error: null, sent: null });
  const replyBusyRef = useRef<Set<string>>(new Set());
  if (replyState.key !== (message?.id ?? null)) {
    setReplyState({ key: message?.id ?? null, pending: false, error: null, sent: null });
  }
  const [unconfirmedNotes, setUnconfirmedNotes] = useState<string[]>([]);
  const [unconfirmedNotice, setUnconfirmedNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const conflict = conflictVersion === edit.source;
  const statusBlocked = edit.status !== edit.savedStatus && (conflict || !edit.stamp.trim());
  const busy = useRef(false);
  const messageDirty =
    edit.status !== edit.savedStatus || stagedNotes.length > 0 || notes.draft.trim() !== "";
  const replyDirty = replyBody.trim() !== "" || replySubject !== `Re: ${message?.topic ?? ""}`;
  const dirty = messageDirty || replyDirty || replyState.pending || unconfirmedNotes.length > 0;
  useUnsavedChangesGuard(open && dirty);
  type HistorySession = { cursor: string | null; inFlight: Promise<HistoryPage> | null };
  const historySession = useRef<HistorySession>({ cursor: null, inFlight: null });
  const messageId = message?.id;
  const historyLoad = useCallback(async () => {
    if (!messageId) throw new Error("No message is open.");
    const session = historySession.current;
    if (session.inFlight) return session.inFlight;
    const request = (async () => {
      const { loadEntityHistoryPageAction } = await import("@/server/admin/actions/history");
      const result = await loadEntityHistoryPageAction(
        "message",
        messageId,
        10,
        session.cursor ?? undefined,
      );
      if (!result.ok) throw new Error(result.error.message);
      session.cursor = result.data.cursor;
      return {
        events: result.data.events.map((event) => ({
          id: event.id,
          label: event.label,
          actor: event.actor,
          at: event.at,
          reason: event.reason,
        })),
        nextCursor: result.data.hasOlder ? result.data.cursor : null,
      };
    })();
    session.inFlight = request;
    try {
      return await request;
    } finally {
      if (session.inFlight === request) session.inFlight = null;
    }
  }, [messageId]);
  if (!message) return null;
  const active = message;
  const activeId = stack.current?.id ?? "detail";
  const canReply = canReplyToMessage({ allowEmailReplies, senderEmail, isSuperAdmin });
  const safeSenderEmail = canReply ? senderEmail : null;
  const needsReason = needsCorrectionReason(
    edit.savedStatus,
    edit.status,
    allowCorrections,
    canCorrectStatus,
  );
  const invalidLength = Boolean(
    fieldLimit(notes.draft, 1000).error || (needsReason && fieldLimit(reason, 500).error),
  );
  async function save() {
    if (busy.current || !messageDirty || statusBlocked || invalidLength) return;
    if (needsReason && !isReasonValid(reason)) {
      setError("Write a reason of at least 10 characters.");
      document.getElementById("message-reason")?.focus();
      return;
    }
    busy.current = true;
    setPending(true);
    setError(null);
    let statusSaved = false;
    let wrote = false;
    try {
      if (edit.status !== edit.savedStatus) {
        const form = new FormData();
        form.set("id", active.id);
        form.set("expectedUpdatedAt", edit.stamp);
        let result;
        if (needsReason) {
          form.set("kind", "message");
          form.set("reason", reason.trim());
          form.set("patch", JSON.stringify({ status: edit.status }));
          const { correctEntityAction } = await import("@/server/admin/actions/corrections");
          result = await correctEntityAction(null, form);
        } else {
          form.set("status", edit.status);
          result = await setMessageStatusAction(null, form);
        }
        if (!result.ok) {
          if (result.error.code === "conflict" || result.error.fieldErrors?.version)
            setConflictVersion(edit.source);
          throw new Error(result.error.message);
        }
        const saved = result.data as AdminMessage;
        setEdit((current) => ({
          ...current,
          savedStatus: edit.status,
          stamp: saved.updatedAt ?? current.stamp,
        }));
        setReason("");
        statusSaved = true;
        wrote = true;
      }
      const queuedNotes = [...stagedNotes, ...(notes.draft.trim() ? [notes.draft.trim()] : [])];
      for (const [index, note] of queuedNotes.entries()) {
        const form = new FormData();
        form.set("id", active.id);
        form.set("note", note);
        let result;
        try {
          result = await addMessageNoteAction(null, form);
        } catch {
          if (index < stagedNotes.length) setStagedNotes((current) => current.slice(1));
          else notes.setDraft("");
          setUnconfirmedNotes((current) => [...current, note]);
          setUnconfirmedNotice(
            statusSaved
              ? "Status saved. Couldn't confirm whether your note was saved. Check the saved notes before sending it again."
              : "Couldn't confirm whether your note was saved. Check the saved notes before sending it again.",
          );
          if (wrote) onChanged();
          return;
        }
        if (!result.ok) {
          if (isUnconfirmedWrite(result.error)) {
            if (index < stagedNotes.length) setStagedNotes((current) => current.slice(1));
            else notes.setDraft("");
            setUnconfirmedNotes((current) => [...current, note]);
            setUnconfirmedNotice(
              statusSaved
                ? "Status saved. Couldn't confirm whether your note was saved. Check the saved notes before sending it again."
                : "Couldn't confirm whether your note was saved. Check the saved notes before sending it again.",
            );
            if (wrote) onChanged();
            return;
          }
          throw new Error(
            statusSaved
              ? `Status saved. Your note wasn't saved. ${result.error.message}`
              : result.error.message,
          );
        }
        wrote = true;
        notes.setNotes(() => result.data.internalNotes);
        if (index < stagedNotes.length) setStagedNotes((current) => current.slice(1));
        else notes.setDraft("");
        setEdit((current) => ({ ...current, stamp: result.data.updatedAt ?? current.stamp }));
      }
      historySession.current = { cursor: null, inFlight: null };
      notify("Saved", { tone: "success" });
      onChanged();
      if (!replyDirty && !replyState.pending && unconfirmedNotes.length === 0) onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save. Try again.");
      if (wrote) onChanged();
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function sendReply() {
    if (!safeSenderEmail) return;
    const targetId = active.id;
    const targetEmail = safeSenderEmail;
    const targetTopic = active.topic;
    if (replyBusyRef.current.has(targetId)) return;
    const rawSubject = replySubject;
    const rawBody = replyBody;
    const sentSubject = rawSubject.trim();
    const sentBody = rawBody.trim();
    replyBusyRef.current.add(targetId);
    setReplyState({ key: targetId, pending: true, error: null, sent: null });
    const form = new FormData();
    form.set("id", targetId);
    form.set("subject", rawSubject);
    form.set("body", rawBody);
    let result;
    try {
      const { replyToMessageAction } = await import("@/server/admin/actions/email");
      result = await replyToMessageAction(null, form);
    } catch {
      replyBusyRef.current.delete(targetId);
      setReplyState((current) =>
        current.key === targetId
          ? {
              key: targetId,
              pending: false,
              error: REPLY_UNCONFIRMED,
              sent: null,
            }
          : current,
      );
      return;
    }
    replyBusyRef.current.delete(targetId);
    if (result.ok) {
      setReplyState((current) =>
        current.key === targetId
          ? {
              key: targetId,
              pending: false,
              error: null,
              sent: {
                testMode: result.data.testMode,
                historyRecorded: result.data.historyRecorded,
                to: targetEmail,
                subject: sentSubject,
                body: sentBody,
              },
            }
          : current,
      );
      setReplySubject(`Re: ${targetTopic}`);
      setReplyBody("");
      historySession.current = { cursor: null, inFlight: null };
      notify(result.data.testMode ? "Reply staged in test mode" : "Reply sent", {
        tone: "success",
      });
      onChanged();
      focusAfterRefresh(REPLY_SENT_CONTROL);
    } else {
      const description = replyError(result.error);
      setReplyState((current) =>
        current.key === targetId
          ? {
              key: targetId,
              pending: false,
              error: description,
              sent: null,
            }
          : current,
      );
      notify(description, { tone: "danger" });
    }
  }
  function requestClose(next: boolean) {
    if (next) {
      onOpenChange(true);
      return;
    }
    if (busy.current) return;
    if (activeId !== "detail") {
      stack.pop();
      return;
    }
    if (replyBusyRef.current.has(active.id)) return;
    if (dirty) {
      stack.push({ id: "discard", title: "Discard changes?", body: null });
      return;
    }
    onOpenChange(false);
  }
  const views: Record<
    string,
    {
      id: string;
      title: string;
      body: ReactNode;
      footer?: ReactNode;
      history?: ReactNode;
      showBack?: boolean;
    }
  > = {
    detail: {
      id: "detail",
      title: message.topic,
      history: (
        <>
          <HistoryButton
            entityKind="message"
            entityId={message.id}
            load={historyLoad}
            onOpenHistory={() => {
              historySession.current = { cursor: null, inFlight: null };
              stack.push({ id: "history", title: "History", body: null });
            }}
          />
          <PermanentDeleteButton
            target={{ kind: "message", id: message.id, label: message.topic, version: edit.stamp }}
            onDeleted={() => {
              onOpenChange(false);
              onChanged();
            }}
          />
        </>
      ),
      body: (
        <div className="msg-detail" data-tour="messages-detail">
          <p className="msg-detail-text">{message.message}</p>
          <dl className="msg-detail-meta">
            <div>
              <dt>From</dt>
              <dd>
                {safeSenderEmail ? (
                  <a href={`mailto:${safeSenderEmail.trim()}`}>
                    {message.sender === "Anonymous"
                      ? "Email provided without a name"
                      : message.sender}
                  </a>
                ) : (
                  message.sender
                )}
              </dd>
            </div>
            <div>
              <dt>Received</dt>
              <dd>{formatReceived(message.date)}</dd>
            </div>
          </dl>
          {!isSuperAdmin && (
            <p className="admin-ui-hint">Only a council admin can reply by email.</p>
          )}
          {replyState.pending && <p role="status">Sending reply…</p>}
          {replyState.error && (
            <p role="alert">
              {replyState.error === REPLY_UNCONFIRMED
                ? REPLY_UNCONFIRMED
                : canReply
                  ? "Reply not sent. Review your draft in Reply by email."
                  : "Reply not sent. Email replies are unavailable."}
            </p>
          )}
          {replyState.sent?.historyRecorded === false && (
            <p role="status">
              {replyState.sent.testMode
                ? "Test reply only. The History entry is unconfirmed."
                : "Reply sent. The History entry is unconfirmed. Don’t send it again."}
            </p>
          )}
          {error || conflict ? (
            <div role="alert">
              <p>{error ?? "Reload to review the latest message before changing its status."}</p>
              {conflict ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => {
                    setError(null);
                    onChanged();
                  }}
                >
                  Reload
                </Button>
              ) : null}
            </div>
          ) : null}
          {unconfirmedNotes.length > 0 ? (
            <div role="status" className="msg-note-unconfirmed">
              <p>
                {unconfirmedNotice ??
                  "Couldn't confirm whether your note was saved. Check the saved notes before sending it again."}
              </p>
              <p className="admin-ui-hint">Unconfirmed note draft (not sent by ordinary Save):</p>
              <ul className="msg-notes" tabIndex={0} aria-label="Unconfirmed note drafts">
                {unconfirmedNotes.map((text, index) => (
                  <li key={`unconfirmed-${index}`} className="msg-note">
                    {text}
                  </li>
                ))}
              </ul>
              <p className="msg-note-actions">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => onChanged()}
                >
                  Check saved notes
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    setUnconfirmedNotes([]);
                    setUnconfirmedNotice(null);
                  }}
                >
                  Dismiss unconfirmed draft
                </Button>
              </p>
            </div>
          ) : null}
          <MessageStatusSection
            message={{ ...message, status: edit.savedStatus }}
            value={edit.status}
            pending={pending}
            allowCorrections={allowCorrections}
            canCorrect={canCorrectStatus}
            missingVersion={!edit.stamp.trim()}
            onChange={(status) => {
              setEdit((current) => ({ ...current, status }));
              setError(null);
            }}
          />
          {needsReason ? (
            <div className="msg-reason">
              <TextareaField
                id="message-reason"
                label="Reason for reopening"
                value={reason}
                {...fieldLimit(reason, 500)}
                minLength={10}
                required
                disabled={pending}
                onChange={(event) => {
                  setReason(event.currentTarget.value);
                  setError(null);
                }}
              />
            </div>
          ) : null}
          <MessageNotesSection
            messageId={message.id}
            notes={[...notes.notes, ...stagedNotes]}
            stagedCount={stagedNotes.length}
            draft={notes.draft}
            pending={pending}
            onAddNote={() => {
              if (pending || !notes.draft.trim()) return;
              setStagedNotes((current) => [...current, notes.draft.trim()]);
              notes.setDraft("");
              setError(null);
            }}
            onDraftChange={(draft) => {
              notes.setDraft(draft);
              setError(null);
            }}
          />
          {pending ? (
            <p className="msg-saving" role="status">
              Saving…
            </p>
          ) : null}
        </div>
      ),
      footer: (
        <>
          {canReply ? (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => stack.push({ id: "reply", title: "Reply by email", body: null })}
            >
              Reply by email
            </Button>
          ) : null}
          <Button variant="secondary" disabled={pending} onClick={() => requestClose(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!messageDirty || statusBlocked || invalidLength}
            loading={pending}
            onClick={() => void save()}
          >
            Save
          </Button>
        </>
      ),
    },
    history: {
      id: "history",
      title: "History",
      body: <HistoryView entityKind="message" entityId={message.id} load={historyLoad} />,
    },
    discard: {
      id: "discard",
      title: "Discard changes?",
      showBack: false,
      body: <p>Your unsaved changes will be lost.</p>,
      footer: (
        <>
          <Button variant="secondary" onClick={() => stack.pop()}>
            Keep editing
          </Button>
          <Button variant="danger" onClick={() => onOpenChange(false)}>
            Discard changes
          </Button>
        </>
      ),
    },
  };
  if (canReply && safeSenderEmail) {
    views.reply = {
      id: "reply",
      title: "Reply by email",
      body: (
        <MessageReplySection
          message={message}
          senderEmail={safeSenderEmail}
          subject={replySubject}
          body={replyBody}
          pending={replyState.pending}
          error={replyState.error}
          sent={replyState.sent}
          onSubjectChange={(value) => {
            if (!replyState.pending) setReplySubject(value);
          }}
          onBodyChange={(value) => {
            if (!replyState.pending) setReplyBody(value);
          }}
          onSend={sendReply}
          onSent={() => {
            setReplySubject(`Re: ${message.topic}`);
            setReplyBody("");
            historySession.current = { cursor: null, inFlight: null };
            onChanged();
          }}
        />
      ),
    };
  }
  const liveStack = {
    ...stack,
    current: views[activeId] ?? views.detail,
    stack:
      activeId !== "detail" && views[activeId] ? [views.detail, views[activeId]] : [views.detail],
  };
  return <DialogStack open={open} onOpenChange={requestClose} stack={liveStack} size="md" />;
}
