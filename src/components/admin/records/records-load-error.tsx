"use client";

import { useRouter } from "next/navigation";
import { LoadingRegion, LoadError, usePageTitle } from "@/components/admin/ui";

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
