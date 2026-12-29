"use client";
import { useOptionSettings } from "@/components/admin/settings/lists-context";
import { optionList } from "@/domain/site-settings";

import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { AdminMeeting } from "@/domain/admin-data";
import {
  Button,
  DateField,
  Dialog,
  ErrorSummary,
  FormActions,
  SelectField,
  TextField,
  useToast,
  useUnsavedChangesGuard,
} from "@/components/admin/ui";
import { MeetingIcon } from "./meeting-icons";
import { createMeetingAction } from "@/server/admin/actions/meetings";
import { useCreationAttempt } from "@/components/admin/creation-attempt";
import type { AdminResult } from "@/server/admin/result";
import {
  focusMeetingError,
  formatDateToken,
  formatTimeRange,
  isWeekday,
  meetingsPageHref,
  nearLimitMaxLength,
  validateTimeRange,
  validateMeetingCreationDate,
} from "./meeting-helpers";

type ScheduleField = "title" | "type" | "date" | "startTime" | "endTime" | "location";
type ScheduleValues = Record<ScheduleField, string>;

function reviewOutcome(result: AdminResult<AdminMeeting> | null) {
  if (!result || result.ok) return null;
  if (result.error.mutationApplied) return "saved";
  return result.error.code === "upstream_error" ? "unconfirmed" : null;
}

async function submitMeeting(
  previous: AdminResult<AdminMeeting> | null,
  form: FormData,
): Promise<AdminResult<AdminMeeting>> {
  // React can queue a second submit before the pending state disables the button.
  if (previous && (previous.ok || reviewOutcome(previous))) return previous;
  try {
    const result = await createMeetingAction(null, form);
    if (result?.ok === true && result.data?.id && result.data.date) return result;
    if (result?.ok === false && result.error?.code) return result;
  } catch {
    // Losing the action response doesn't tell us whether the insert committed.
  }
  return { ok: false, error: { code: "upstream_error", message: "Meeting save unconfirmed" } };
}

const FIELD_LABELS: Record<string, string> = {
  title: "Title",
  date: "Date",
  type: "Type",
  meetingType: "Type",
  startTime: "Start time",
  endTime: "End time",
  timeLabel: "End time",
  location: "Location",
};

export function MeetingScheduleDialog({
  open,
  onOpenChange,
  today,
  initialDate = today,
  mode = "schedule",
  expectedTermId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: string;
  initialDate?: string;
  mode?: "schedule" | "past";
  expectedTermId?: string;
  onCreated: (meeting: AdminMeeting) => void;
}) {
  const recordingPast = mode === "past";
  const actionLabel = recordingPast ? "Record past meeting" : "Schedule meeting";
  const defaultTime = recordingPast ? "" : "16:00";
  const defaultEndTime = recordingPast ? "" : "18:00";
  const optionSettings = useOptionSettings();
  const options = optionList(optionSettings, "meetingTypes");
  const [state, formAction, pending] = useActionState(submitMeeting, null);
  const [dismissedState, setDismissedState] = useState<AdminResult<AdminMeeting> | null>(null);
  const activeState = state === dismissedState ? null : state;
  const review = reviewOutcome(activeState);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [values, setValues] = useState<ScheduleValues>({
    title: "",
    type: options[0]?.value ?? "",
    date: initialDate,
    startTime: defaultTime,
    endTime: defaultEndTime,
    location: "",
  });
  const [errors, setErrors] = useState<Partial<Record<ScheduleField, string>>>({});
  const [editedAfterResult, setEditedAfterResult] = useState(false);
  const firstError = useRef<string | null>(null);
  const handledMeetingId = useRef<string | null>(null);
  const [initialCreationKey, setInitialCreationKey] = useState(() => crypto.randomUUID());
  const attempt = useCreationAttempt("meeting", open);
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const restored =
    attempt.restored && attempt.restored.key !== resolvedKey ? attempt.restored : null;
  const reviewedTermId = restored?.termId || expectedTermId;
  const earlierTerm = restored?.termId && expectedTermId && restored.termId !== expectedTermId;
  const creationBlocked = !attempt.ready || Boolean(earlierTerm);
  const creationKey = restored?.key ?? initialCreationKey;
  useEffect(() => {
    if (state && (state.ok || (state.ok === false && state.error.mutationApplied)))
      attempt.resolve(creationKey);
  }, [attempt, creationKey, state]);
  const notify = useToast();
  const serverErrors =
    activeState?.ok === false && !editedAfterResult && !pending
      ? activeState.error.fieldErrors
      : undefined;
  const errorItems = useMemo(
    () => [
      ...Object.entries(errors)
        .filter(([, message]) => Boolean(message))
        .map(([field, message]) => ({
          fieldId: field === "type" ? "meeting-type" : `meeting-${field}`,
          label: FIELD_LABELS[field] ?? field,
          message: message ?? "",
        })),
      ...Object.entries(serverErrors ?? {})
        .filter(([, message]) => Boolean(message))
        .map(([field, message]) => ({
          fieldId: `meeting-${field === "meetingType" ? "type" : field === "timeLabel" ? "endTime" : field}`,
          label: FIELD_LABELS[field] ?? "Meeting",
          message,
        })),
      ...(activeState?.ok === false &&
      !editedAfterResult &&
      Object.values(serverErrors ?? {}).every((message) => !message)
        ? [{ id: "meeting-title", message: activeState.error.message }]
        : []),
    ],
    [activeState, editedAfterResult, errors, serverErrors],
  );

  useEffect(() => {
    if (review || errorItems.length === 0) return;
    const first = errorItems[0];
    if (!first) return;
    const target = "fieldId" in first ? first.fieldId : first.id;
    if (firstError.current === target) return;
    firstError.current = target;
    focusMeetingError(target);
  }, [errorItems, review]);

  useEffect(() => {
    if (state?.ok !== true || handledMeetingId.current === state.data.id) return;
    handledMeetingId.current = state.data.id;
    notify(
      state.mode === "sandbox"
        ? "Saved in test mode"
        : recordingPast
          ? "Past meeting recorded"
          : "Meeting scheduled",
      {
        tone: "success",
      },
    );
    onCreated(state.data);
  }, [notify, onCreated, recordingPast, state]);

  function change(field: ScheduleField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
    setEditedAfterResult(true);
    firstError.current = null;
  }

  const firstSubmitConflict =
    !restored &&
    activeState?.ok === false &&
    activeState.error.code === "conflict" &&
    !activeState.error.mutationApplied;

  function startFreshMeeting() {
    if ((!restored && !firstSubmitConflict) || pending) return;
    const keyToResolve = restored?.key ?? creationKey;
    attempt.resolve(keyToResolve);
    if (restored) setResolvedKey(restored.key);
    setInitialCreationKey(crypto.randomUUID());
    setDismissedState(state);
    setErrors({});
    setEditedAfterResult(true);
    firstError.current = null;
    requestAnimationFrame(() => document.getElementById("meeting-title")?.focus());
  }

  function validate(event: FormEvent<HTMLFormElement>) {
    if (creationBlocked) {
      event.preventDefault();
      return;
    }
    const next: Partial<Record<ScheduleField, string>> = {};
    if (!values.title.trim()) next.title = "Title is required";
    const dateError = validateMeetingCreationDate(values.date, today, mode);
    if (dateError) next.date = dateError;
    // Location, start and end times are optional on the server (validation.ts
    // allows empty location and timeLabel). Only a half-filled range is wrong.
    const timeError =
      values.startTime || values.endTime
        ? validateTimeRange(values.startTime, values.endTime)
        : undefined;
    if (timeError) next.endTime = timeError;
    setErrors(next);
    firstError.current = null;
    if (Object.keys(next).length > 0) event.preventDefault();
    else {
      attempt.remember({ termId: reviewedTermId ?? "", key: creationKey });
      setEditedAfterResult(false);
    }
  }

  const weekendWarning = Boolean(values.date) && !isWeekday(values.date);
  const dirty =
    values.title !== "" ||
    values.date !== initialDate ||
    values.location !== "" ||
    values.type !== (options[0]?.value ?? "") ||
    values.startTime !== defaultTime ||
    values.endTime !== defaultEndTime;
  useUnsavedChangesGuard(open && dirty && !review);
  if (review) {
    const saved = review === "saved";
    // Fetch a fresh list even if the action response (and cache invalidation) was lost.
    const reviewMeetings = () =>
      window.location.replace(
        meetingsPageHref(new URLSearchParams(), { when: "all", date: values.date }),
      );
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) reviewMeetings();
        }}
        title={saved ? "Meeting saved" : "Meeting save unconfirmed"}
        closeLabel="Close and review meetings"
        focusView="review"
        footer={
          <Button type="button" variant="primary" onClick={reviewMeetings}>
            Review meetings
          </Button>
        }
      >
        <p className="meetings-form-intro" role="alert">
          {saved
            ? "We couldn’t load the saved meeting’s details. Don’t enter it again."
            : "The meeting may already be saved. Check the list before entering it again."}{" "}
          Look for “<span className="meetings-primary-cell__title">{values.title.trim()}</span>” on{" "}
          {formatDateToken(values.date)}.
        </p>
        <p className="meetings-primary-cell__title">
          {[values.type, formatTimeRange(values.startTime, values.endTime), values.location.trim()]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </Dialog>
    );
  }
  function requestClose() {
    if (pending) return;
    if (confirmDiscard) {
      setConfirmDiscard(false);
      return;
    }
    if (dirty) setConfirmDiscard(true);
    else onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      title={confirmDiscard ? "Discard meeting draft?" : actionLabel}
      initialFocus={confirmDiscard ? "cancel" : "title"}
      focusView={confirmDiscard ? "discard" : "schedule"}
      description={
        confirmDiscard ? "Your unsaved meeting will be lost if you discard it." : undefined
      }
      footer={
        confirmDiscard ? (
          <div className="meetings-review-actions">
            <Button
              type="button"
              variant="secondary"
              data-dialog-cancel
              onClick={() => setConfirmDiscard(false)}
            >
              Keep editing
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Discard draft
            </Button>
          </div>
        ) : (
          <div className="meetings-footer-actions">
            <FormActions
              dirty={dirty}
              saving={pending}
              secondary={
                <Button type="button" variant="secondary" disabled={pending} onClick={requestClose}>
                  Cancel
                </Button>
              }
            >
              <Button
                type="submit"
                form="meeting-form"
                variant="primary"
                disabled={creationBlocked}
                loading={pending}
                icon={<MeetingIcon name="plus" />}
              >
                {actionLabel}
              </Button>
            </FormActions>
          </div>
        )
      }
      size="md"
    >
      <div hidden={confirmDiscard}>
        <form
          id="meeting-form"
          action={formAction}
          onSubmit={validate}
          inert={pending}
          aria-busy={pending}
          className="meetings-form meetings-schedule-form"
        >
          {restored || firstSubmitConflict ? (
            <div role="status">
              <p>
                {earlierTerm && restored
                  ? `An unconfirmed meeting draft belongs to an earlier term (${restored.termId}). Check that term’s meetings first. This form won’t add the meeting to the current term unless you start a new entry.`
                  : restored
                    ? "An earlier meeting save in this term wasn’t confirmed. Retrying the same draft reuses its safety key. If you already checked the list and want to enter a different meeting, start a new entry."
                    : "That request conflicted with an existing meeting key. Check the meetings list first; if you want to submit this draft as a new entry, start a new meeting."}
              </p>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={startFreshMeeting}
              >
                {earlierTerm ? "Start a new meeting in the current term" : "Start a new meeting"}
              </Button>
            </div>
          ) : null}
          {recordingPast ? (
            <p className="meetings-form-intro">
              Record a meeting from the current academic term. Dates use Asia/Manila time; today’s
              meetings keep the Today label. Attendance starts as Not recorded. Earlier dates lock
              meeting details and agenda after saving. Recorded attendance corrections require
              permission and a reason. Minutes and attachments belong in Records.
            </p>
          ) : null}
          <ErrorSummary errors={errorItems} />
          {activeState?.ok === false && !editedAfterResult && !pending && !serverErrors ? (
            <p className="meetings-form-error" role="alert">
              {activeState.error.message}
            </p>
          ) : null}
          <TextField
            id="meeting-title"
            label="Title"
            maxLength={nearLimitMaxLength(values.title, 120)}
            value={values.title}
            onChange={(event) => change("title", event.currentTarget.value)}
            required
            aria-required="true"
            error={errors.title ?? serverErrors?.title}
          />
          <SelectField
            id="meeting-type"
            name="meetingType"
            label="Type"
            value={values.type}
            onChange={(event) => change("type", event.currentTarget.value)}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectField>
          <DateField
            id="meeting-date"
            label="Date"
            min={recordingPast ? undefined : today}
            max={recordingPast ? today : undefined}
            value={values.date}
            onChange={(event) => change("date", event.currentTarget.value)}
            required
            aria-required="true"
            error={errors.date ?? serverErrors?.date}
          />
          {weekendWarning && !recordingPast ? (
            <p className="meetings-field-warning" role="status">
              This date is on a weekend. Check that officers are available.
            </p>
          ) : null}
          <div className="meetings-time-fields">
            <TextField
              id="meeting-startTime"
              label="Start time"
              hint={
                recordingPast
                  ? "Leave both times empty if the hours are unknown."
                  : "Leave both times empty if the hours aren’t set."
              }
              type="time"
              value={values.startTime}
              onChange={(event) => change("startTime", event.currentTarget.value)}
              error={errors.startTime}
            />
            <TextField
              id="meeting-endTime"
              label="End time"
              type="time"
              value={values.endTime}
              onChange={(event) => change("endTime", event.currentTarget.value)}
              error={errors.endTime ?? serverErrors?.timeLabel}
            />
          </div>
          <input type="hidden" name="expectedTermId" value={reviewedTermId ?? ""} />
          <input type="hidden" name="creationKey" value={creationKey} />
          <input type="hidden" name="title" value={values.title} />
          <input type="hidden" name="date" value={values.date} />
          <input type="hidden" name="location" value={values.location} />
          <input
            type="hidden"
            name="timeLabel"
            value={formatTimeRange(values.startTime, values.endTime)}
          />
          <TextField
            id="meeting-location"
            label="Location"
            maxLength={nearLimitMaxLength(values.location, 120)}
            value={values.location}
            onChange={(event) => change("location", event.currentTarget.value)}
            error={errors.location ?? serverErrors?.location}
          />
        </form>
      </div>
    </Dialog>
  );
}
