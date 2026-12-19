"use client";

import { Button, IconButton, TextField } from "@/components/admin/ui";
import type { EditorDraft } from "../project-editor-helpers";
import { EditorReadOnlyValue, EditorSection } from "./section";

const MAX_OBJECTIVES = 12;

export function ObjectivesSection({
  draft,
  errors,
  locked = false,
  onChange,
}: {
  draft: EditorDraft;
  errors: Record<string, string>;
  locked?: boolean;
  onChange: (patch: Partial<EditorDraft>) => void;
}) {
  function setObjective(index: number, value: string) {
    onChange({ objectives: draft.objectives.map((item, i) => (i === index ? value : item)) });
  }

  function moveObjective(index: number, direction: -1 | 1) {
    const next = [...draft.objectives];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(target, 0, item);
    onChange({ objectives: next });
    requestAnimationFrame(() => {
      document.getElementById(`edit-objective-${target}`)?.focus({ preventScroll: false });
    });
  }

  function removeObjective(index: number) {
    onChange({ objectives: draft.objectives.filter((_, i) => i !== index) });
  }

  return (
    <EditorSection id="section-objectives" title="Objectives" helpId="project-editor.objectives">
      {draft.objectives.length === 0 ? (
        <p className="project-editor-empty">No objectives yet.</p>
      ) : (
        <ol className="project-editor-objective-list">
          {draft.objectives.map((objective, index) => {
            const fieldId = `edit-objective-${index}`;
            if (locked)
              return (
                <li key={fieldId}>
                  <EditorReadOnlyValue label={`Objective ${index + 1}`}>
                    {objective}
                  </EditorReadOnlyValue>
                </li>
              );
            return (
              <li key={`objective-${index}`} className="project-editor-objective-row">
                <TextField
                  id={fieldId}
                  label={`Objective ${index + 1}`}
                  maxLength={200}
                  value={objective}
                  error={errors[fieldId]}
                  onChange={(event) => setObjective(index, event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.altKey && event.key === "ArrowUp") {
                      event.preventDefault();
                      moveObjective(index, -1);
                    }
                    if (event.altKey && event.key === "ArrowDown") {
                      event.preventDefault();
                      moveObjective(index, 1);
                    }
                  }}
                />
                <div
                  className="project-editor-objective-actions"
                  role="group"
                  aria-label={`Reorder objective ${index + 1}`}
                >
                  <IconButton
                    type="button"
                    variant="secondary"
                    label="Move up"
                    disabled={index === 0}
                    onClick={() => moveObjective(index, -1)}
                  >
                    <span aria-hidden="true">↑</span>
                  </IconButton>
                  <IconButton
                    type="button"
                    variant="secondary"
                    label="Move down"
                    disabled={index === draft.objectives.length - 1}
                    onClick={() => moveObjective(index, 1)}
                  >
                    <span aria-hidden="true">↓</span>
                  </IconButton>
                  <IconButton
                    type="button"
                    variant="secondary"
                    label="Remove objective"
                    onClick={() => removeObjective(index)}
                  >
                    <span aria-hidden="true">×</span>
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {!locked && draft.objectives.length < MAX_OBJECTIVES ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="admin-kit-inline-add"
          onClick={() => onChange({ objectives: [...draft.objectives, ""] })}
        >
          Add objective
        </Button>
      ) : null}
    </EditorSection>
  );
}
