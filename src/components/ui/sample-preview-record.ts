export type SamplePreviewKind = "Document" | "Photo" | "Receipt" | "Report";

export type SamplePreviewRecord = {
  title: string;
  kind: SamplePreviewKind;
  id?: string;
  date?: string;
  status?: string;
  format?: string;
  filePath?: string;
};

export function previewKindForType(type: string): SamplePreviewKind {
  const normalized = type.toLowerCase();
  if (normalized.includes("photo")) return "Photo";
  if (normalized.includes("receipt") || normalized.includes("or-")) return "Receipt";
  if (normalized.includes("report") || normalized.includes("liquidation")) return "Report";
  return "Document";
}
