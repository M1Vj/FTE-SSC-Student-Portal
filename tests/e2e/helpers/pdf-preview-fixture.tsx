import { useState } from "react";
import { createRoot } from "react-dom/client";
import { DocumentViewerDialog } from "@/components/public/document-viewer-dialog";

export const syntheticPdfTitle = "Synthetic PDF preview fixture";
export const syntheticPdfPath = "/documents/synthetic-preview-fixture.pdf";

function Fixture() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        View synthetic PDF
      </button>
      <DocumentViewerDialog
        document={{
          id: "SYNTHETIC-PREVIEW-001",
          title: syntheticPdfTitle,
          format: "PDF",
          filePath: syntheticPdfPath,
          description: "Test-only generated PDF. No council document is restored.",
        }}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

export function mount() {
  createRoot(document.getElementById("pdf-preview-fixture-root")!).render(<Fixture />);
}
