"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Button, Surface } from "@/components/admin/ui";
import { PermanentDeleteButton } from "@/components/admin/ui/permanent-delete-button";
import type { LegacyDocumentCatalog, LegacyDocumentSection } from "@/domain/legacy-documents";
import styles from "./document-list.module.css";

const subscribeHydration = () => () => undefined;

export function LegacyDocumentList({
  section,
  catalog,
}: {
  section: LegacyDocumentSection;
  catalog: LegacyDocumentCatalog | null;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  // Do not offer a click until the client can handle it.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  const title = section === "finances" ? "Legacy finance documents" : "Reports";

  return (
    <div
      className={styles.surface}
      id={section === "finances" ? "legacy-finance-documents" : undefined}
    >
      <Surface
        header={{
          title,
          end: catalog?.entries.length ? (
            <Button
              className={styles.target}
              variant="ghost"
              disabled={!hydrated}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "Hide entries" : "Show entries"}
            </Button>
          ) : null,
        }}
      >
        {!catalog ? (
          <div className={styles.feedback}>
            <span role="alert">Document entries could not be loaded.</span>
            <Button className={styles.target} variant="ghost" onClick={() => router.refresh()}>
              Retry
            </Button>
          </div>
        ) : catalog.entries.length === 0 ? (
          <p className={styles.metadata}>No entries for this term.</p>
        ) : expanded ? (
          <ul className={styles.list}>
            {catalog.entries.map((entry) => (
              <li className={styles.row} key={entry.id}>
                <div className={styles.file}>
                  <div className={styles.text}>
                    <strong className={styles.name} title={entry.title}>
                      {entry.title}
                    </strong>
                    <p className={styles.metadata}>
                      {[entry.id, entry.type, entry.date, entry.status].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </div>
                <PermanentDeleteButton
                  className={styles.target}
                  target={{
                    kind: "legacy-document",
                    section,
                    termId: catalog.termId,
                    id: entry.id,
                    label: entry.title,
                    impact: entry.fileKind
                      ? "Project links that identify this entry are removed. The file URL is unchanged."
                      : "Project links that identify this entry are removed.",
                  }}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </Surface>
    </div>
  );
}
