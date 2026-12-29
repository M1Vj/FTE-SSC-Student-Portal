import type { ReactNode } from "react";
import { ButtonLink, StatusChip } from "@/components/admin/ui";

export function EditorToolbar({
  published,
  publicationPending = false,
  publicHref,
  history,
  children,
}: {
  published: boolean;
  publicationPending?: boolean;
  publicHref?: string;
  history?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="project-editor-toprow">
      <StatusChip tone={published && !publicationPending ? "success" : "default"}>
        {publicationPending ? "Check publication" : published ? "Published" : "Draft"}
      </StatusChip>
      {history}
      {publicHref && !publicationPending ? (
        <ButtonLink
          variant="ghost"
          href={publicHref}
          target="_blank"
          prefetch={false}
          rel="noreferrer"
        >
          View public page <span className="admin-kit-sr-only">(opens in a new tab)</span>
        </ButtonLink>
      ) : null}
      {children}
    </div>
  );
}
