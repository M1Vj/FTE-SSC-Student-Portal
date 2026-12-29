"use client";

import { SwitchField } from "@/components/admin/ui";
import type { ReactNode } from "react";
import type { EditorDraft, PublicSectionsDraft } from "../project-editor-helpers";
import { EditorSection } from "./section";

export function VisibilitySection({
  draft,
  published,
  errors,
  onChange,
  children,
}: {
  draft: EditorDraft;
  published: boolean;
  errors: Record<string, string>;
  onChange: (patch: Partial<EditorDraft>) => void;
  children?: ReactNode;
}) {
  return (
    <EditorSection
      id="section-visibility"
      title="Who can see it"
      helpId="project-editor.visibility"
      tourTarget="project-editor-visibility"
    >
      <div className="project-editor-switch-list">
        {!published ? (
          <p className="project-editor-empty">
            This project is a draft. Saving these settings keeps it private.
          </p>
        ) : null}
        <SwitchField
          id="edit-details-public"
          label="Public page"
          hint="Turn off to hide the separate project page while keeping the published card."
          helpId="project-editor.public-page"
          checked={draft.detailsPublic}
          error={errors["edit-details-public"]}
          onChange={(event) => onChange({ detailsPublic: event.currentTarget.checked })}
        />
        <SwitchField
          id="edit-card-meta-public"
          label="Show amount, timeline and committee on the card"
          hint="This setting applies when the public page is off. While it is on, visitors can still open the card details."
          helpId="project-editor.card-details"
          checked={draft.cardMetaPublic}
          error={errors["edit-card-meta-public"]}
          onChange={(event) => onChange({ cardMetaPublic: event.currentTarget.checked })}
        />
      </div>
      {children}
    </EditorSection>
  );
}

const sectionOptions: readonly { key: keyof PublicSectionsDraft; label: string; hint: string }[] = [
  {
    key: "overview",
    label: "Rationale and objectives",
    hint: "Show the project's rationale and objectives.",
  },
  {
    key: "results",
    label: "Results",
    hint: "Show status notes, progress and results. The project status stays visible.",
  },
  { key: "evidence", label: "Evidence", hint: "Show the project's evidence photos." },
  { key: "documents", label: "Documents", hint: "Show records linked to this project." },
];

export function PublicSections({
  draft,
  errors,
  onChange,
}: {
  draft: EditorDraft;
  errors: Record<string, string>;
  onChange: (patch: Partial<EditorDraft>) => void;
}) {
  return (
    <EditorSection
      id="section-public-sections"
      title="Public page sections"
      helpId="project-editor.public-sections"
    >
      <div className="project-editor-switch-list project-editor-public-sections-grid">
        {sectionOptions.map((section) => (
          <SwitchField
            key={section.key}
            id={`edit-public-section-${section.key}`}
            label={section.label}
            hint={section.hint}
            checked={draft.publicSections[section.key]}
            error={errors[`edit-public-section-${section.key}`]}
            onChange={(event) =>
              onChange({
                publicSections: {
                  ...draft.publicSections,
                  [section.key]: event.currentTarget.checked,
                },
              })
            }
          />
        ))}
      </div>
    </EditorSection>
  );
}
