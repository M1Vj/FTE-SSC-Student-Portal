"use client";

import { Button } from "../ui/buttons";

export function CsvImportGuide({
  csv,
  filename,
  instructions,
}: {
  csv: string;
  filename: string;
  instructions: string;
}) {
  function download() {
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ minWidth: 0 }}>
      <p>{instructions}</p>
      <pre
        role="region"
        aria-label="CSV template example"
        tabIndex={0}
        style={{ overflowX: "auto" }}
      >
        <code>{csv.replaceAll("\r\n", "\n")}</code>
      </pre>
      <Button onClick={download}>Download template</Button>
    </div>
  );
}
