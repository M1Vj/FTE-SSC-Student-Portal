"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, LoadingRegion, LoadError, usePageTitle } from "@/components/admin/ui";

export function CorrectionSettingsNotice({ onRetry }: { onRetry: () => void | Promise<void> }) {
  const [pending, retry] = useTransition();
  return (
    <div className="adm-state adm-state--warning" role="status">
      <p className="adm-state__body">
        {pending
          ? "Checking correction settings…"
          : "Could not load correction settings. Corrections are unavailable for now."}
      </p>
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          retry(async () => {
            try {
              await onRetry();
            } catch {
              // Keep the notice and retry available until fresh settings arrive.
            }
          })
        }
      >
        Retry correction settings
      </Button>
    </div>
  );
}

/** Shared loading fallback that still sets the page title (rule 11). */
export function RecordsLoading() {
  usePageTitle({ title: "Records" });
  return (
    <div className="rec-page">
      <LoadingRegion label="Records" message="Loading records…" />
    </div>
  );
}

/** Shared load-error state with Retry for the records register. */
export function RecordsLoadError() {
  usePageTitle({ title: "Records" });
  const router = useRouter();
  return (
    <div className="rec-page">
      <div className="rec-load-error">
        <LoadError what="records" onRetry={() => router.refresh()} />
      </div>
    </div>
  );
}
