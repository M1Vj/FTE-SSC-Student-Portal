"use client";

import type { ReactNode } from "react";
import {
  Button,
  RadioGroupField,
  SelectField,
  TextField,
  TextareaField,
  useToast,
} from "@/components/admin/ui";
import type { EditorDraft } from "../project-editor-helpers";
import { EditorSection } from "./section";

export function BasicsSection({
  draft,
  errors,
  initialSlug,
  committees,
  locked,
  onChange,
  notice,
}: {
  draft: EditorDraft;
  errors: Record<string, string>;
  initialSlug: string;
  committees: readonly string[];
  locked: boolean;
  onChange: (patch: Partial<EditorDraft>) => void;
  notice?: ReactNode;
}) {
  const notify = useToast();
  const address = `/projects/${draft.slug}`;
  const addressPreview = (
    <span id="project-editor-address-preview" className="adm-editor-address-preview">
      {address}
    </span>
  );

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(address, window.location.origin).href);
      notify("Link copied", { tone: "success" });
    } catch {
      notify("Could not copy the link. Select the web address to copy it.", { tone: "danger" });
    }
  }

  return (
    <EditorSection
      id="section-basics"
      title="Basics"
      helpId="project-editor.basics"
      tourTarget="project-editor-help"
    >
      {!locked ? (
        <p className="project-editor-mobile-title" aria-hidden="true">
          {draft.name}
        </p>
      ) : null}
      <div className="project-editor-stack">
        <div className="project-editor-grid-2 project-editor-basics-grid">
          {locked ? (
            <fieldset className="project-editor-fieldset project-editor-public-fields" disabled>
              <TextareaField
                id="edit-name"
                label="Project name"
                className="project-editor-locked-text"
                value={draft.name}
                rows={1}
                readOnly
              />
            </fieldset>
          ) : (
            <TextField
              id="edit-name"
              label="Project name"
              helpId="project-editor.name"
              required
              minLength={3}
              maxLength={120}
              value={draft.name}
              error={errors["edit-name"]}
              onChange={(event) => onChange({ name: event.currentTarget.value })}
            />
          )}

          <div className="project-editor-address">
            {locked ? (
              <TextareaField
                id="edit-web-address"
                label="Web address"
                className="project-editor-locked-text"
                value={address}
                rows={1}
                readOnly
              />
            ) : draft.showSlugField ? (
              <TextField
                id="edit-slug"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                label="Web address"
                className="adm-editor-web-address"
                aria-describedby="project-editor-address-preview"
                prefix="/projects/"
                placeholder="school-project"
                preview={addressPreview}
                hint={draft.slug !== initialSlug ? "Changing this breaks old links." : undefined}
                helpId="project-editor.slug"
                value={draft.slug}
                error={errors["edit-slug"]}
                maxLength={60}
                onChange={(event) => {
                  const slug = event.currentTarget.value;
                  onChange({ slug, slugChanged: slug.trim() !== initialSlug });
                }}
              />
            ) : (
              <TextField
                id="edit-web-address"
                label="Web address"
                readOnly
                value={address}
                helpId="project-editor.slug"
                aria-describedby="project-editor-address-preview"
                preview={addressPreview}
              />
            )}
            <Button
              type="button"
              variant="secondary"
              className="project-editor-address__change"
              disabled={!locked && draft.showSlugField && !!errors["edit-slug"]}
              onClick={locked ? copyLink : () => onChange({ showSlugField: !draft.showSlugField })}
            >
              {locked ? "Copy link" : draft.showSlugField ? "Close" : "Change"}
            </Button>
          </div>
        </div>
        {notice}
        <fieldset
          className="project-editor-fieldset project-editor-public-fields project-editor-stack"
          disabled={locked}
        >
          <RadioGroupField
            id="edit-status"
            name="project-status"
            label="Status"
            helpId="project-editor.status"
            required
            value={draft.status}
            error={errors["edit-status"]}
            options={[
              {
                value: "Proposed",
                label: "Proposed",
              },
              { value: "Ongoing", label: "Ongoing" },
              { value: "Completed", label: "Completed" },
            ]}
            onChange={(event) => onChange({ status: event.currentTarget.value })}
          />

          <SelectField
            id="edit-committee"
            label="Responsible committee"
            helpId="project-editor.committee"
            value={draft.committee}
            error={errors["edit-committee"]}
            onChange={(event) => onChange({ committee: event.currentTarget.value })}
          >
            <option value="">Choose a committee</option>
            {committees.map((committee) => (
              <option key={committee} value={committee}>
                {committee}
              </option>
            ))}
          </SelectField>

          <TextareaField
            id="edit-summary"
            label="Card summary"
            helpId="project-editor.summary"
            maxLength={280}
            rows={3}
            value={draft.summary}
            error={errors["edit-summary"]}
            onChange={(event) => onChange({ summary: event.currentTarget.value })}
          />

          <TextareaField
            id="edit-description"
            label="Full description"
            helpId="project-editor.description"
            maxLength={4000}
            rows={7}
            value={draft.description}
            error={errors["edit-description"]}
            onChange={(event) => onChange({ description: event.currentTarget.value })}
          />
        </fieldset>
      </div>
    </EditorSection>
  );
}
