"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { DocumentViewerDialog } from "@/components/public/document-viewer-dialog";
import type { SamplePreviewRecord } from "./sample-preview-record";

export type { SamplePreviewRecord } from "./sample-preview-record";

type SamplePreviewContextValue = {
  openPreview: (record: SamplePreviewRecord) => void;
};

const SamplePreviewContext = createContext<SamplePreviewContextValue | null>(null);

export function SamplePreviewProvider({ children }: { children: ReactNode }) {
  const [record, setRecord] = useState<SamplePreviewRecord | null>(null);
  const openPreview = useCallback((nextRecord: SamplePreviewRecord) => {
    setRecord(nextRecord);
  }, []);

  return (
    <SamplePreviewContext.Provider value={{ openPreview }}>
      {children}
      <DocumentViewerDialog
        open={record !== null}
        onOpenChange={(open) => {
          if (!open) setRecord(null);
        }}
        title={record?.title}
        description={
          record ? (record.id ? `${record.kind} · ${record.id}` : `${record.kind} metadata`) : ""
        }
        closeLabel="Close preview"
        className="sample-preview-dialog"
        document={
          record
            ? {
                id: record.id ?? "DOC",
                title: record.title,
                type: record.kind,
                date: record.date,
                status: record.status ?? "Published",
                format: record.format ?? "PDF",
                // No synthesized fallback: records without a real file stay
                // metadata-only behind the viewer guard.
                filePath: record.filePath,
              }
            : null
        }
      />
    </SamplePreviewContext.Provider>
  );
}

export function useSamplePreview() {
  const context = useContext(SamplePreviewContext);
  if (!context) {
    throw new Error("useSamplePreview must be used within a SamplePreviewProvider");
  }
  return context;
}
