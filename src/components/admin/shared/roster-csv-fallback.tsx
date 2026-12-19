"use client";

import { useState, type ReactNode } from "react";
import { STUDENT_CSV_HEADER, STUDENT_CSV_TEMPLATE } from "@/domain/student-roster-csv";
import { Button } from "../ui";
import styles from "./settings-roster.module.css";

export function RosterCsvFallback({
  children,
  instructions,
  filename,
  open,
  onOpenChange,
}: {
  children: ReactNode;
  instructions: string;
  filename: string;
  open?: boolean;
  onOpenChange?: (value: boolean) => void;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  const example = STUDENT_CSV_TEMPLATE.split("\r\n")[1];

  async function copyHeader() {
    try {
      await navigator.clipboard.writeText(STUDENT_CSV_HEADER);
      setCopyStatus("Header copied.");
    } catch {
      setCopyStatus("Could not copy the header. Select the text to copy it.");
    }
  }

  function download() {
    const url = URL.createObjectURL(
      new Blob([STUDENT_CSV_TEMPLATE], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={styles.fallback}>
      <div className={styles.divider}>or</div>
      <details open={open} onToggle={(event) => onOpenChange?.(event.currentTarget.open)}>
        <summary>Paste or upload a CSV instead</summary>
        <div className={styles.csv}>
          <p>{instructions}</p>
          <div className={styles.header}>
            <code data-testid="student-csv-header">{STUDENT_CSV_HEADER}</code>
            <Button aria-label="Copy CSV header" onClick={() => void copyHeader()}>
              Copy
            </Button>
          </div>
          <p>Example row</p>
          <code>{example}</code>
          <p role="status" className={styles.copyStatus}>
            {copyStatus}
          </p>
          <div>
            <Button onClick={download}>Download template</Button>
          </div>
          {children}
        </div>
      </details>
    </div>
  );
}
