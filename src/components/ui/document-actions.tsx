"use client";

import { DocumentActionLabel } from "./document-action-label";
import type { SamplePreviewRecord } from "./sample-preview-record";
import { useSamplePreview } from "./sample-preview";

export function DocumentActions({ record }: { record: SamplePreviewRecord }) {
  const { openPreview } = useSamplePreview();
  return (
    <div className="hero-actions">
      <button
        className="button public-document-action"
        type="button"
        aria-label={`View document for ${record.title}`}
        onClick={() => openPreview(record)}
      >
        <DocumentActionLabel />
      </button>
    </div>
  );
}
