"use client";

import { useId, useState } from "react";
import { CheckboxField, IconButton, TextField } from "@/components/admin/ui";
import type { EditorDraft } from "../project-editor-helpers";
import { SDG_GOALS } from "../sdgs";
import { EditorSection } from "./section";

const tagsSupported = false;

const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 24;

export function SdgSection({
  draft,
  onChange,
}: {
  draft: EditorDraft;
  onChange: (patch: Partial<EditorDraft>) => void;
}) {
  const [tagInput, setTagInput] = useState("");
  const [tagError, setTagError] = useState("");
  const [goalError, setGoalError] = useState("");
  const describedId = useId();

  function toggleGoal(goal: number) {
    if (draft.sdgs.includes(goal)) {
      onChange({ sdgs: draft.sdgs.filter((value) => value !== goal) });
      setGoalError("");
      return;
    }
    if (draft.sdgs.length >= 5) {
      setGoalError("You can pick up to 5 goals.");
      return;
    }
    onChange({ sdgs: [...draft.sdgs, goal].sort((a, b) => a - b) });
    setGoalError("");
  }

  function addTag() {
    const value = tagInput.trim();
    if (!value) return;
    if (value.length > MAX_TAG_LENGTH) {
      setTagError(`Keep each tag to ${MAX_TAG_LENGTH} characters or fewer.`);
      return;
    }
    if (draft.tags.length >= MAX_TAGS) {
      setTagError(`You can add up to ${MAX_TAGS} tags.`);
      return;
    }
    if (draft.tags.some((tag) => tag.toLowerCase() === value.toLowerCase())) {
      setTagError(`“${value}” is already added.`);
      return;
    }
    onChange({ tags: [...draft.tags, value] });
    setTagInput("");
    setTagError("");
  }

  function removeTag(tag: string) {
    onChange({ tags: draft.tags.filter((value) => value !== tag) });
    setTagError("");
  }

  return (
    <EditorSection
      id="section-sdgs"
      title="UN Sustainable Development Goals (SDGs)"
      helpId="project-editor.sdgs"
    >
      <div
        className="project-editor-sdg-grid"
        role="group"
        aria-describedby={`${describedId}-count`}
      >
        {SDG_GOALS.map((goal) => {
          const checked = draft.sdgs.includes(goal.number);
          return (
            <div key={goal.number} className="project-editor-sdg-row">
              <span
                className="project-editor-sdg-dot"
                style={{ background: goal.color }}
                aria-hidden="true"
              />
              <CheckboxField
                id={`edit-sdg-${goal.number}`}
                label={`${goal.number} ${goal.shortName}`}
                checked={checked}
                onChange={() => toggleGoal(goal.number)}
              />
            </div>
          );
        })}
      </div>
      <p className="project-editor-sdg-count" id={`${describedId}-count`} role="status">
        {draft.sdgs.length} selected (maximum 5)
      </p>
      {goalError ? (
        <p className="project-editor-inline-error" role="alert">
          {goalError}
        </p>
      ) : null}
      {tagsSupported ? (
        <div className="project-editor-tags">
          <TextField
            id="edit-tags"
            label="Custom tags"
            helpId="project-editor.tags"
            hint="Press Enter to add a tag. Use up to 8 tags, 24 characters each."
            error={tagError || undefined}
            value={tagInput}
            maxLength={MAX_TAG_LENGTH}
            onChange={(event) => {
              setTagInput(event.currentTarget.value);
              if (tagError) setTagError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addTag();
              }
            }}
          />
          {draft.tags.length > 0 ? (
            <ul className="project-editor-tag-list" aria-label="Added tags">
              {draft.tags.map((tag) => (
                <li key={tag} className="project-editor-tag">
                  <span>{tag}</span>
                  <IconButton
                    type="button"
                    variant="secondary"
                    label={`Remove tag ${tag}`}
                    onClick={() => removeTag(tag)}
                  >
                    <span aria-hidden="true">×</span>
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </EditorSection>
  );
}
