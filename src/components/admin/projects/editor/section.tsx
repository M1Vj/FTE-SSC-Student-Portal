"use client";

import type { ReactNode } from "react";
import { HelpTip } from "@/components/admin/ui";

export function EditorReadOnlyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="project-editor-readonly">
      <span className="admin-kit-field__label">{label}</span>
      <p>{children || "—"}</p>
    </div>
  );
}

export function EditorSection({
  id,
  title,
  helpId,
  tourTarget,
  children,
}: {
  id: string;
  title: string;
  helpId: string;
  tourTarget?: string;
  children: ReactNode;
}) {
  return (
    <section
      className="project-editor-section"
      id={id}
      aria-labelledby={`${id}-title`}
      tabIndex={-1}
      data-tour={tourTarget}
    >
      <h2 className="project-editor-section__title" id={`${id}-title`}>
        {title} <HelpTip id={helpId} />
      </h2>
      <div className="project-editor-section__body">{children}</div>
    </section>
  );
}
