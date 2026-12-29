"use client";
import { useOptionSettings } from "@/components/admin/settings/lists-context";
import { optionList, optionLabel } from "@/domain/site-settings";

import {
  useActionState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import type { AdminMeeting } from "@/domain/admin-data";
import {
  Button,
  DateField,
  EmptyState,
  ErrorSummary,
  FormActions,
  IconButton,
  SelectField,
  TextField,
  useToast,
  useUnsavedChangesGuard,
  type ErrorSummaryItem,
} from "@/components/admin/ui";
import { updateMeetingAction } from "@/server/admin/actions/meetings";
import {
  focusMeetingError,
  formatTimeRange,
  formatMeetingDay,
  moveAgendaItem,
  nearLimitMaxLength,
  parseTimeRange,
  validateTimeRange,
} from "./meeting-helpers";

type DetailValues = {
  title: string;
  date: string;
  location: string;
  meetingType: string;
  startTime: string;
  endTime: string;
};

function useDraftVersion(serverVersion: string, matchesServer: boolean) {
  const [version, setVersion] = useState(serverVersion);
  const [loaded, setLoaded] = useState({ version: serverVersion, adopted: matchesServer });
  // Revalidation can arrive before the dialog's own-save callback. Keep a
  // refused adoption pending so that later provenance can lift the same stamp.
  if (loaded.version !== serverVersion || (!loaded.adopted && matchesServer)) {
    setLoaded({ version: serverVersion, adopted: matchesServer });
    if (matchesServer) setVersion(serverVersion);
  }
  return [version, setVersion] as const;
}

function MeetingFormActions({
  formId,
  label,
  dirty,
  pending,
  onCancel,
  footerTarget,
}: {
  formId: string;
  label: string;
  dirty: boolean;
  pending: boolean;
  onCancel?: () => void;
  footerTarget?: HTMLElement | null;
}) {
  const actions = (
    <FormActions
      dirty={dirty}
      saving={pending}
      secondary={
        onCancel ? (
          <Button type="button" variant="secondary" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
        ) : undefined
      }
    >
      <Button type="submit" form={formId} variant="primary" loading={pending}>
        {label}
      </Button>
    </FormActions>
  );
  return footerTarget ? createPortal(actions, footerTarget) : actions;
}

function fieldId(field: string): string {
  if (field === "meetingType") return "meeting-detail-type";
  if (field === "timeLabel") return "meeting-detail-end-time";
  return `meeting-detail-${field}`;
}

function makeErrorItems(errors: Record<string, string> | undefined): ErrorSummaryItem[] {
  if (!errors) return [];
  return Object.entries(errors)
    .filter(([, message]) => Boolean(message))
    .map(([field, message]) => ({
      fieldId: fieldId(field),
      label: field === "timeLabel" ? "End time" : field === "meetingType" ? "Type" : field,
      message,
    }));
}

export function MeetingDetailsForm({
  meeting,
  ownSave = false,
  readOnly = false,
  correctionsOn = false,
  onCancel,
  onSaved,
  onDirtyChange,
  footerTarget,
}: {
  meeting: AdminMeeting;
  ownSave?: boolean;
  readOnly?: boolean;
  /** Held meeting + corrections on: the locked note points at the attendance correction. */
  correctionsOn?: boolean;
  /** Dialog close for the Cancel action (O4: footer always shows Cancel + primary). */
  onCancel?: () => void;
  /** Server-returned meeting after a successful save (dialog lifts the version, F3). */
  onSaved?: (updated: AdminMeeting) => void;
  onDirtyChange?: (dirty: boolean, pending: boolean) => void;
  footerTarget?: HTMLElement | null;
}) {
  const optionSettings = useOptionSettings();
  const options = optionList(optionSettings, "meetingTypes", meeting.meetingType);
  const initialRange = parseTimeRange(meeting.timeLabel);
  const initial: DetailValues = {
    title: meeting.title,
    date: meeting.date,
    location: meeting.location,
    meetingType: meeting.meetingType,
    startTime: initialRange.start,
    endTime: initialRange.end,
  };
  const [values, setValues] = useState(initial);
  const [version, setVersion] = useDraftVersion(
    meeting.updatedAt ?? "",
    ownSave || JSON.stringify(values) === JSON.stringify(initial),
  );
  const [state, formAction, pending] = useActionState(updateMeetingAction, null);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [editedAfterResult, setEditedAfterResult] = useState(false);
  const lastResult = useRef<typeof state>(null);
  const notify = useToast();
  const serverErrors =
    state?.ok === false && !editedAfterResult && !pending ? state.error.fieldErrors : undefined;
  const errors = useMemo(() => {
    const next = [...makeErrorItems(localErrors), ...makeErrorItems(serverErrors)];
    if (state?.ok === false && !editedAfterResult && !serverErrors)
      next.push({ id: "meeting-detail-error", message: state.error.message });
    return next;
  }, [editedAfterResult, localErrors, serverErrors, state]);

  useEffect(() => {
    if (!state || state === lastResult.current) return;
    lastResult.current = state;
    if (state.ok) {
      setVersion(state.data.updatedAt ?? "");
      notify(state.mode === "sandbox" ? "Saved in test mode" : "Saved", { tone: "success" });
      onSaved?.(state.data);
      return;
    }
    const first = errors[0];
    const id =
      first && "fieldId" in first ? first.fieldId : first && "id" in first ? first.id : null;
    if (id) focusMeetingError(id);
  }, [errors, notify, onSaved, state, setVersion]);

  function change(field: keyof DetailValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setLocalErrors((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
    setEditedAfterResult(true);
  }

  function validate(event: FormEvent<HTMLFormElement>) {
    const next: Record<string, string> = {};
    if (!values.title.trim()) next.title = "Title is required";
    if (!values.date) next.date = "Date is required";
    // The server accepts an empty location and an empty time range
    // (validation.ts parseMeetingPatch, 0-120 with allowEmpty). Requiring them
    // here would lock an officer out of editing a meeting whose place or hours
    // were never set, and would contradict the Location help text.
    const timeError =
      values.startTime || values.endTime
        ? validateTimeRange(values.startTime, values.endTime)
        : undefined;
    if (timeError) next.timeLabel = timeError;
    setLocalErrors(next);
    setEditedAfterResult(false);
    if (Object.keys(next).length > 0) event.preventDefault();
  }

  const timeChanged = values.startTime !== initial.startTime || values.endTime !== initial.endTime;
  const dirty = Object.keys(initial).some(
    (key) => values[key as keyof DetailValues] !== initial[key as keyof DetailValues],
  );
  useUnsavedChangesGuard(!readOnly && dirty);
  useEffect(() => {
    onDirtyChange?.(!readOnly && dirty, pending);
    return () => onDirtyChange?.(false, false);
  }, [dirty, pending, readOnly, onDirtyChange]);

  if (readOnly) {
    return (
      <div className="meet-readonly">
        <dl>
          <div>
            <dt>Title</dt>
            <dd>{meeting.title}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{optionLabel(optionSettings, "meetingTypes", meeting.meetingType)}</dd>
          </div>
          <div>
            <dt>Date</dt>
            <dd>{formatMeetingDay(meeting.date)}</dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>
              {formatTimeRange(
                parseTimeRange(meeting.timeLabel).start,
                parseTimeRange(meeting.timeLabel).end,
              ) || "Not set"}
            </dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>{meeting.location || "Not set"}</dd>
          </div>
        </dl>
        <p className="meet-locked-note">
          {correctionsOn
            ? "Details stay locked. To fix attendance, open the Attendance tab and choose Correct attendance…."
            : "Past meetings are locked. Turn on corrections in Settings to change them."}
        </p>
      </div>
    );
  }

  const versionConflict =
    state?.ok === false &&
    !editedAfterResult &&
    !pending &&
    (state.error.code === "conflict" ||
      state.error.message.toLowerCase().includes("changed") ||
      state.error.message.toLowerCase().includes("reload"));

  return (
    <form
      id="meeting-details-form"
      inert={pending}
      aria-busy={pending}
      action={formAction}
      onSubmit={validate}
      className="meetings-form"
    >
      <ErrorSummary errors={errors} />
      {state?.ok === false && !editedAfterResult && !pending && !serverErrors ? (
        <p id="meeting-detail-error" className="meetings-form-error" role="alert">
          {state.error.message}{" "}
          {versionConflict ? (
            <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
              Reload
            </Button>
          ) : null}
        </p>
      ) : null}
      <input type="hidden" name="id" value={meeting.id} />
      <input type="hidden" name="version" value={version} />
      <input
        type="hidden"
        name="timeLabel"
        value={timeChanged ? formatTimeRange(values.startTime, values.endTime) : meeting.timeLabel}
      />
      <TextField
        id="meeting-detail-title"
        label="Title"
        name="title"
        maxLength={nearLimitMaxLength(values.title, 120)}
        value={values.title}
        onChange={(event) => change("title", event.currentTarget.value)}
        error={localErrors.title ?? serverErrors?.title}
        required
        aria-required="true"
      />
      <SelectField
        id="meeting-detail-type"
        name="meetingType"
        label="Type"
        value={values.meetingType}
        onChange={(event) => change("meetingType", event.currentTarget.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
            {option.archived ? " (archived)" : ""}
          </option>
        ))}
      </SelectField>
      <DateField
        id="meeting-detail-date"
        label="Date"
        name="date"
        value={values.date}
        onChange={(event) => change("date", event.currentTarget.value)}
        error={localErrors.date ?? serverErrors?.date}
        required
        aria-required="true"
      />
      <div className="meetings-time-fields">
        <TextField
          id="meeting-detail-start-time"
          label="Start time"
          type="time"
          value={values.startTime}
          onChange={(event) => change("startTime", event.currentTarget.value)}
          hint="Leave both times empty if the hours aren’t set."
        />
        <TextField
          id="meeting-detail-end-time"
          label="End time"
          type="time"
          value={values.endTime}
          onChange={(event) => change("endTime", event.currentTarget.value)}
          error={localErrors.timeLabel ?? serverErrors?.timeLabel}
        />
      </div>
      <TextField
        id="meeting-detail-location"
        label="Location"
        name="location"
        maxLength={nearLimitMaxLength(values.location, 120)}
        value={values.location}
        onChange={(event) => change("location", event.currentTarget.value)}
        error={localErrors.location ?? serverErrors?.location}
      />
      <MeetingFormActions
        formId="meeting-details-form"
        label="Save details"
        dirty={dirty}
        pending={pending}
        onCancel={onCancel}
        footerTarget={footerTarget}
      />
    </form>
  );
}

type AgendaDraft = { id: string; time: string; label: string };

export function MeetingAgendaEditor({
  meeting,
  ownSave = false,
  onCancel,
  onSaved,
  onDirtyChange,
  footerTarget,
}: {
  meeting: AdminMeeting;
  ownSave?: boolean;
  /** Dialog close for the Cancel action (O4). */
  onCancel?: () => void;
  /** Server-returned meeting after a successful save (dialog lifts the version, F3). */
  onSaved?: (updated: AdminMeeting) => void;
  onDirtyChange?: (dirty: boolean, pending: boolean) => void;
  footerTarget?: HTMLElement | null;
}) {
  const initial = meeting.agenda.map((item, index) => ({ ...item, id: `agenda-${index + 1}` }));
  const [items, setItems] = useState<AgendaDraft[]>(initial);
  const unchanged =
    items.length === meeting.agenda.length &&
    items.every(
      ({ time, label }, index) =>
        time === meeting.agenda[index].time && label === meeting.agenda[index].label,
    );
  const [version, setVersion] = useDraftVersion(meeting.updatedAt ?? "", ownSave || unchanged);
  const [draft, setDraft] = useState({ time: "", label: "" });
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});
  const [editedAfterResult, setEditedAfterResult] = useState(false);
  const [state, formAction, pending] = useActionState(updateMeetingAction, null);
  const lastResult = useRef<typeof state>(null);
  const nextId = useRef(initial.length + 1);
  const focusAfterListChange = useRef<{ itemId: string | null } | null>(null);
  const notify = useToast();
  const serverErrors =
    state?.ok === false && !editedAfterResult && !pending ? state.error.fieldErrors : undefined;
  const errors = useMemo<ErrorSummaryItem[]>(() => {
    const next: ErrorSummaryItem[] = [
      ...Object.entries(draftErrors)
        .filter(([, message]) => Boolean(message))
        .map(([field, message]) => ({
          fieldId: field,
          label: field === "agenda-label" ? "Agenda item" : "Time",
          message,
        })),
      ...Object.entries(itemErrors)
        .filter(([, message]) => Boolean(message))
        .map(([field, message]) => ({
          fieldId: field,
          label: field.includes("time") ? "Time" : "Agenda item",
          message,
        })),
      ...Object.entries(serverErrors ?? {})
        .filter(([, message]) => Boolean(message))
        .map(([field, message]) => ({
          fieldId: "agenda-label",
          label: field.toLocaleLowerCase().includes("time") ? "Time" : "Agenda item",
          message,
        })),
    ];
    if (
      state?.ok === false &&
      !editedAfterResult &&
      Object.values(serverErrors ?? {}).every((message) => !message)
    )
      next.push({ id: "agenda-error", message: state.error.message });
    return next;
  }, [draftErrors, editedAfterResult, itemErrors, serverErrors, state]);

  useEffect(() => {
    if (!state || state === lastResult.current) return;
    lastResult.current = state;
    if (state.ok) {
      setVersion(state.data.updatedAt ?? "");
      notify(state.mode === "sandbox" ? "Saved in test mode" : "Saved", { tone: "success" });
      onSaved?.(state.data);
      return;
    }
    const first = errors[0];
    const id =
      first && "fieldId" in first ? first.fieldId : first && "id" in first ? first.id : null;
    if (id) focusMeetingError(id);
  }, [errors, notify, onSaved, state, setVersion]);

  useLayoutEffect(() => {
    const target = focusAfterListChange.current;
    if (!target) return;
    focusAfterListChange.current = null;
    const row = target.itemId ? document.getElementById(`agenda-row-${target.itemId}`) : null;
    (row ?? document.getElementById("agenda-label"))?.focus();
  }, [items]);

  function addItem() {
    const nextErrors: Record<string, string> = {};
    if (draft.time.length > 20) nextErrors["agenda-time"] = "Time must be 20 characters or fewer";
    if (draft.label.trim().length < 2)
      nextErrors["agenda-label"] = "Agenda item must be at least 2 characters";
    if (draft.label.trim().length > 160)
      nextErrors["agenda-label"] = "Agenda item must be 160 characters or fewer";
    setDraftErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || items.length >= 30) {
      document.getElementById(Object.keys(nextErrors)[0] ?? "agenda-label")?.focus();
      return;
    }
    setItems((current) => [
      ...current,
      { id: `agenda-${nextId.current++}`, time: draft.time.trim(), label: draft.label.trim() },
    ]);
    setDraft({ time: "", label: "" });
    setEditedAfterResult(true);
  }

  function updateItem(id: string, field: "time" | "label", value: string) {
    setItems((current) =>
      current.map((entry) => (entry.id === id ? { ...entry, [field]: value } : entry)),
    );
    setEditedAfterResult(true);
    const errorId = `agenda-${field}-${id}`;
    setItemErrors((current) => {
      if (!current[errorId]) return current;
      const message =
        field === "time"
          ? value.length > 20
            ? "Time must be 20 characters or fewer"
            : ""
          : value.trim().length < 2
            ? "Agenda item must be at least 2 characters"
            : value.trim().length > 160
              ? "Agenda item must be 160 characters or fewer"
              : "";
      if (message) return { ...current, [errorId]: message };
      const next = { ...current };
      delete next[errorId];
      return next;
    });
  }

  function updateDraft(field: "time" | "label", value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setEditedAfterResult(true);
    const errorId = field === "time" ? "agenda-time" : "agenda-label";
    setDraftErrors((current) => {
      if (!current[errorId]) return current;
      const message =
        field === "time"
          ? value.length > 20
            ? "Time must be 20 characters or fewer"
            : ""
          : value.trim().length < 2
            ? "Agenda item must be at least 2 characters"
            : value.trim().length > 160
              ? "Agenda item must be 160 characters or fewer"
              : "";
      if (message) return { ...current, [errorId]: message };
      const next = { ...current };
      delete next[errorId];
      return next;
    });
  }

  function removeItem(id: string) {
    const index = items.findIndex((item) => item.id === id);
    focusAfterListChange.current = { itemId: items[index + 1]?.id ?? items[index - 1]?.id ?? null };
    setEditedAfterResult(true);
    setItems((current) => current.filter((entry) => entry.id !== id));
  }

  function moveItem(id: string, offset: -1 | 1) {
    const index = items.findIndex((item) => item.id === id);
    focusAfterListChange.current = { itemId: id };
    setEditedAfterResult(true);
    setItems((current) => moveAgendaItem(current, index, offset));
  }

  function handleRowKey(event: React.KeyboardEvent<HTMLLIElement>, id: string) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    moveItem(id, event.key === "ArrowUp" ? -1 : 1);
  }

  function validate(event: FormEvent<HTMLFormElement>) {
    if (draft.time || draft.label) {
      event.preventDefault();
      setDraftErrors({
        "agenda-label": "Add this item or clear the draft before saving the agenda.",
      });
      document.getElementById("agenda-label")?.focus();
      return;
    }
    setDraftErrors({});
    const invalid = items.find(
      (item) =>
        item.label.trim().length < 2 || item.label.trim().length > 160 || item.time.length > 20,
    );
    if (!invalid) {
      setEditedAfterResult(false);
      return;
    }
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (invalid.label.trim().length < 2)
      nextErrors[`agenda-label-${invalid.id}`] = "Agenda item must be at least 2 characters";
    if (invalid.label.trim().length > 160)
      nextErrors[`agenda-label-${invalid.id}`] = "Agenda item must be 160 characters or fewer";
    if (invalid.time.length > 20)
      nextErrors[`agenda-time-${invalid.id}`] = "Time must be 20 characters or fewer";
    setItemErrors(nextErrors);
    document.getElementById(Object.keys(nextErrors)[0] ?? `agenda-row-${invalid.id}`)?.focus();
  }

  const dirty = !unchanged || Boolean(draft.time || draft.label);
  useUnsavedChangesGuard(dirty);
  useEffect(() => {
    onDirtyChange?.(dirty, pending);
    return () => onDirtyChange?.(false, false);
  }, [dirty, pending, onDirtyChange]);

  const versionConflict =
    state?.ok === false &&
    !editedAfterResult &&
    !pending &&
    (state.error.code === "conflict" ||
      state.error.message.toLowerCase().includes("changed") ||
      state.error.message.toLowerCase().includes("reload"));

  return (
    <form
      id="meeting-agenda-form"
      inert={pending}
      aria-busy={pending}
      action={formAction}
      onSubmit={validate}
      className="meetings-form"
    >
      <ErrorSummary errors={errors} />
      {state?.ok === false &&
      !editedAfterResult &&
      !pending &&
      Object.values(serverErrors ?? {}).every((message) => !message) ? (
        <p id="agenda-error" className="meetings-form-error" role="alert">
          {state.error.message}{" "}
          {versionConflict ? (
            <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
              Reload
            </Button>
          ) : null}
        </p>
      ) : null}
      <input type="hidden" name="id" value={meeting.id} />
      <input type="hidden" name="version" value={version} />
      <input
        type="hidden"
        name="agenda"
        value={JSON.stringify(items.map(({ time, label }) => ({ time, label })))}
      />
      {items.length ? (
        <ol className="meetings-agenda-list meet-agenda-scroll" aria-label="Agenda items">
          {items.map((item, index) => (
            <li
              key={item.id}
              id={`agenda-row-${item.id}`}
              tabIndex={0}
              aria-label={`Agenda item ${index + 1}`}
              onKeyDown={(event) => handleRowKey(event, item.id)}
            >
              <span className="meetings-agenda-index" aria-hidden="true">
                {index + 1}
              </span>
              <div className="meetings-agenda-fields">
                <TextField
                  id={`agenda-label-${item.id}`}
                  label="Agenda item"
                  maxLength={nearLimitMaxLength(item.label, 160)}
                  value={item.label}
                  error={itemErrors[`agenda-label-${item.id}`]}
                  onChange={(event) => updateItem(item.id, "label", event.currentTarget.value)}
                />
                <TextField
                  id={`agenda-time-${item.id}`}
                  label="Time"
                  maxLength={nearLimitMaxLength(item.time, 20)}
                  value={item.time}
                  error={itemErrors[`agenda-time-${item.id}`]}
                  onChange={(event) => updateItem(item.id, "time", event.currentTarget.value)}
                />
              </div>
              <div className="meetings-agenda-actions">
                <IconButton
                  label={`Move up agenda item ${index + 1}`}
                  icon={<span aria-hidden="true">↑</span>}
                  disabled={index === 0}
                  aria-keyshortcuts="Alt+ArrowUp"
                  onClick={() => moveItem(item.id, -1)}
                />
                <IconButton
                  label={`Move down agenda item ${index + 1}`}
                  icon={<span aria-hidden="true">↓</span>}
                  disabled={index === items.length - 1}
                  aria-keyshortcuts="Alt+ArrowDown"
                  onClick={() => moveItem(item.id, 1)}
                />
                <IconButton
                  label={`Remove agenda item ${index + 1}`}
                  icon={<span aria-hidden="true">×</span>}
                  variant="ghost"
                  onClick={() => removeItem(item.id)}
                />
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState title="No agenda items yet" />
      )}
      <div className="meetings-agenda-add">
        <TextField
          id="agenda-label"
          label="Agenda item"
          maxLength={nearLimitMaxLength(draft.label, 160)}
          value={draft.label}
          onChange={(event) => updateDraft("label", event.currentTarget.value)}
          error={draftErrors["agenda-label"]}
        />
        <TextField
          id="agenda-time"
          label="Time"
          maxLength={nearLimitMaxLength(draft.time, 20)}
          value={draft.time}
          onChange={(event) => updateDraft("time", event.currentTarget.value)}
          error={draftErrors["agenda-time"]}
        />
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="admin-kit-inline-add"
        onClick={addItem}
        disabled={items.length >= 30}
      >
        Add item
      </Button>
      <p className="meetings-form-hint">
        Up to 30 agenda items. Press Alt+ArrowUp or Alt+ArrowDown on a row to move it.
      </p>
      <p className="meetings-save-status" role="status" aria-live="polite">
        {pending ? "Saving agenda…" : ""}
      </p>
      <MeetingFormActions
        formId="meeting-agenda-form"
        label="Save agenda"
        dirty={dirty}
        pending={pending}
        onCancel={onCancel}
        footerTarget={footerTarget}
      />
    </form>
  );
}
