"use client";

import { Button, DateField, IconButton, NumberField, TextField } from "@/components/admin/ui";
import { formatAdminDate } from "@/components/admin/shared/format-date";
import type { EditorDraft, MilestoneDraft } from "../project-editor-helpers";
import { newMilestoneKey, sortMilestonesByDate } from "../project-editor-helpers";
import { EditorReadOnlyValue, EditorSection } from "./section";

const MAX_MILESTONES = 20;
const progressSupported = false;

export function TimelineSection({
  draft,
  baseline,
  errors,
  locked = false,
  onChange,
}: {
  draft: EditorDraft;
  baseline?: Pick<EditorDraft, "startDate" | "endDate" | "unparsedTimeline">;
  errors: Record<string, string>;
  locked?: boolean;
  onChange: (patch: Partial<EditorDraft>) => void;
}) {
  const progressValue = draft.progress.trim() === "" ? null : Number(draft.progress);
  const progressPercent =
    progressValue !== null && Number.isFinite(progressValue)
      ? Math.min(100, Math.max(0, Math.round(progressValue)))
      : null;
  const saved = baseline ?? draft;
  const displayed = locked ? saved : draft;
  const hasPendingTimeline =
    locked &&
    (draft.startDate.trim() !== saved.startDate.trim() ||
      draft.endDate.trim() !== saved.endDate.trim() ||
      draft.unparsedTimeline !== saved.unparsedTimeline);
  const pendingLabel =
    !draft.unparsedTimeline && !draft.startDate.trim() && !draft.endDate.trim()
      ? "Pending timeline clear (not saved)."
      : !draft.unparsedTimeline && saved.unparsedTimeline
        ? "Pending timeline replacement (not saved)."
        : "Pending timeline change (not saved).";

  function setMilestone(key: string, patch: Partial<MilestoneDraft>) {
    onChange({
      milestones: draft.milestones.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    });
  }

  function sortMilestones() {
    onChange({ milestones: sortMilestonesByDate(draft.milestones) });
  }

  return (
    <EditorSection id="section-timeline" title="Timeline" helpId="project-editor.timeline">
      {displayed.unparsedTimeline ? (
        <div className="project-editor-stack" role="status">
          <EditorReadOnlyValue label="Saved timeline">
            {displayed.unparsedTimeline}
          </EditorReadOnlyValue>
          <p className="project-editor-empty">
            {locked
              ? "Part of this saved timeline could not be read as a calendar date."
              : "Part of this saved timeline could not be read as a calendar date and will be kept unchanged unless you replace or clear it."}
          </p>
          {!locked ? (
            <div className="project-editor-grid-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!draft.startDate && !draft.endDate}
                onClick={() => onChange({ unparsedTimeline: "" })}
              >
                Replace timeline
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onChange({ startDate: "", endDate: "", unparsedTimeline: "" })}
              >
                Clear timeline
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {hasPendingTimeline ? (
        <p className="project-editor-empty" role="status">
          {pendingLabel}
        </p>
      ) : null}
      <div className="project-editor-grid-2">
        {locked ? (
          <>
            <EditorReadOnlyValue label="Start date">
              {formatAdminDate(displayed.startDate)}
            </EditorReadOnlyValue>
            <EditorReadOnlyValue label="End date">
              {formatAdminDate(displayed.endDate)}
            </EditorReadOnlyValue>
          </>
        ) : (
          <>
            <DateField
              id="edit-start"
              label="Start date"
              helpId="project-editor.start"
              value={draft.startDate}
              error={errors["edit-start"]}
              onChange={(event) => onChange({ startDate: event.currentTarget.value })}
            />
            <DateField
              id="edit-end"
              label="End date"
              helpId="project-editor.end"
              value={draft.endDate}
              error={errors["edit-end"]}
              onChange={(event) => onChange({ endDate: event.currentTarget.value })}
            />
          </>
        )}
      </div>
      <h3 className="project-editor-subhead">Milestones</h3>
      {draft.milestones.length === 0 ? (
        <p className="project-editor-empty">No milestones yet.</p>
      ) : (
        <ol className="project-editor-milestone-list">
          {draft.milestones.map((milestone, index) => (
            <li key={milestone.key} className="project-editor-milestone-row">
              <TextField
                id={`edit-milestone-label-${index}`}
                label={`Milestone ${index + 1}`}
                helpId="project-editor.milestones"
                maxLength={120}
                value={milestone.label}
                error={errors[`edit-milestone-label-${index}`]}
                onChange={(event) =>
                  setMilestone(milestone.key, { label: event.currentTarget.value })
                }
              />
              {locked ? (
                <EditorReadOnlyValue label="Date">
                  {formatAdminDate(milestone.date)}
                </EditorReadOnlyValue>
              ) : (
                <DateField
                  id={`edit-milestone-date-${index}`}
                  label="Date"
                  value={milestone.date}
                  error={errors[`edit-milestone-date-${index}`]}
                  onChange={(event) =>
                    setMilestone(milestone.key, { date: event.currentTarget.value })
                  }
                  onBlur={sortMilestones}
                />
              )}
              <IconButton
                type="button"
                variant="secondary"
                label="Remove milestone"
                className="project-editor-row-remove"
                onClick={() =>
                  onChange({
                    milestones: draft.milestones.filter((item) => item.key !== milestone.key),
                  })
                }
              >
                <span aria-hidden="true">×</span>
              </IconButton>
            </li>
          ))}
        </ol>
      )}
      {draft.milestones.length < MAX_MILESTONES ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="admin-kit-inline-add"
          onClick={() =>
            onChange({
              milestones: [...draft.milestones, { key: newMilestoneKey(), label: "", date: "" }],
            })
          }
        >
          Add milestone
        </Button>
      ) : null}
      {progressSupported ? (
        <>
          <h3 className="project-editor-subhead">Progress</h3>
          <div className="project-editor-progress-row">
            <NumberField
              id="edit-progress"
              label="Progress"
              helpId="project-editor.progress"
              hint="Enter a number from 0 to 100."
              min={0}
              max={100}
              value={draft.progress}
              error={errors["edit-progress"]}
              onChange={(event) => onChange({ progress: event.currentTarget.value })}
            />
            <span className="project-editor-percent" aria-hidden="true">
              %
            </span>
          </div>
          <div
            className="project-editor-bar"
            role="img"
            aria-label={
              progressPercent === null
                ? "No progress entered"
                : `Progress ${progressPercent} percent`
            }
          >
            <span style={{ width: `${progressPercent ?? 0}%` }} />
          </div>
        </>
      ) : null}
    </EditorSection>
  );
}
