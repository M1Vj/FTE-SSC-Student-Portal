"use client";

import { useEffect, useRef, useState } from "react";
import {
  keepRosterDetails,
  settingsRosterChanges,
  type CurrentRosterStudent,
  type SettingsRoster,
  type SettingsRosterSummary,
} from "@/domain/settings-roster-reuse";
import type { AdminResult } from "@/server/admin/result";
import { Button, ButtonLink, Surface } from "../ui";
import { useAdminIdentity } from "../ui/admin-identity";
import { formatAdminDate } from "./format-date";
import styles from "./settings-roster.module.css";

const formatCount = (value: number) => value.toLocaleString("en-US");

export function SettingsRosterChoice({
  current,
  loadSummary,
  loadRoster,
  onApply,
}: {
  current: readonly CurrentRosterStudent[];
  loadSummary: () => Promise<AdminResult<SettingsRosterSummary>>;
  loadRoster: () => Promise<AdminResult<SettingsRoster>>;
  onApply: (roster: SettingsRoster) => string | null | Promise<string | null>;
}) {
  const { isSuperAdmin } = useAdminIdentity();
  const [summary, setSummary] = useState<SettingsRosterSummary | null>(null);
  const [preview, setPreview] = useState<SettingsRoster | null>(null);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const [summaryAttempt, setSummaryAttempt] = useState(0);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const previewRef = useRef<HTMLParagraphElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    void loadSummary()
      .then((result) => {
        if (!active) return;
        if (result.ok) setSummary(result.data);
        else setError(result.error.message);
      })
      .catch(() => {
        if (active) setError("Could not load the student roster. Try again.");
      });
    return () => {
      active = false;
    };
  }, [loadSummary, summaryAttempt]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    if (preview) previewRef.current?.focus();
  }, [preview]);

  async function showPreview() {
    setError("");
    setBusy(true);
    setPreview(null);
    try {
      const result = await loadRoster();
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      const { count, rows, updatedAt } = result.data;
      setSummary({ count, updatedAt });
      if (rows.length || result.data.skippedIds?.length) setPreview(result.data);
    } catch {
      setError("Could not load the student roster. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function closePreview() {
    setPreview(null);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus());
  }

  async function applyPreview() {
    if (!preview) return;
    setApplying(true);
    setError("");
    try {
      const message = await onApply(preview);
      if (message) setError(message);
      else closePreview();
    } catch {
      setError(
        "Could not confirm the roster was applied. Check the current roster before retrying.",
      );
    } finally {
      setApplying(false);
    }
  }

  const changes = preview && settingsRosterChanges(current, preview.rows);
  const details = keepRosterDetails(current, preview?.rows ?? []);
  const replacing = current.length > 0;
  const skippedIds = preview?.skippedIds ?? [];
  const loaded = (preview?.rows.length ?? 0) + skippedIds.length;
  return (
    <div className={styles.choice}>
      <Surface header={{ title: "Use the student roster" }}>
        {summary ? (
          summary.count > 0 ? (
            <>
              <p className={styles.muted}>
                {formatCount(summary.count)} {summary.count === 1 ? "student" : "students"} from
                Student roster.
                {summary.updatedAt && ` Updated ${formatAdminDate(summary.updatedAt)}.`}
              </p>
              {!preview && (
                <Button
                  ref={trigger}
                  variant="primary"
                  loading={busy}
                  disabled={applying}
                  onClick={() => void showPreview()}
                >
                  {busy ? "Loading roster…" : `Use student roster (${formatCount(summary.count)})`}
                </Button>
              )}
            </>
          ) : (
            <>
              <p className={styles.muted}>
                The student roster is empty.
                {!isSuperAdmin &&
                  " Ask a council admin or an officer with Clearance to add students."}
              </p>
              {isSuperAdmin && <ButtonLink href="/admin/roster">Open student roster</ButtonLink>}
            </>
          )
        ) : error ? (
          <Button
            onClick={() => {
              setError("");
              setSummaryAttempt((attempt) => attempt + 1);
            }}
          >
            Try again
          </Button>
        ) : (
          <p className={styles.muted} role="status">
            Checking student roster…
          </p>
        )}
        {preview && changes && (
          <div className={styles.preview} aria-label="student roster preview" role="region">
            <p ref={previewRef} role="status" tabIndex={-1} className={styles.summary}>
              Adds {formatCount(changes.adds)}
              {replacing &&
                ` · Removes ${formatCount(changes.removes)} · Keeps ${formatCount(changes.keeps)}`}
            </p>
            {details.kept > 0 && (
              <p className={styles.muted}>
                {formatCount(details.kept)} {details.kept === 1 ? "student keeps" : "students keep"}{" "}
                the program or year already in this list. The student roster has none for them.
              </p>
            )}
            {preview.count > loaded && (
              <p className={styles.muted}>
                Loaded {formatCount(loaded)} of {formatCount(preview.count)} students. The remaining{" "}
                {formatCount(preview.count - loaded)} were not loaded.
              </p>
            )}
            {skippedIds.length > 0 && (
              <details className={styles.skipped}>
                <summary>
                  {formatCount(skippedIds.length)}{" "}
                  {skippedIds.length === 1 ? "student" : "students"} skipped: name longer than 120
                  characters
                </summary>
                <ul>
                  {skippedIds.map((id) => (
                    <li key={id}>{id}</li>
                  ))}
                </ul>
              </details>
            )}
            {preview.rows.length > 0 && (
              <table aria-label="First students in the student roster">
                <thead>
                  <tr>
                    <th scope="col">Student ID</th>
                    <th scope="col">Name</th>
                    <th scope="col">Program</th>
                    <th scope="col">Year</th>
                  </tr>
                </thead>
                <tbody>
                  {details.rows.slice(0, 5).map(({ studentId, name, program, year }) => (
                    <tr key={studentId}>
                      <td className={styles.id}>{studentId}</td>
                      <td>{name}</td>
                      <td>{program || "—"}</td>
                      <td>{year || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className={styles.actions}>
              <Button disabled={applying} onClick={closePreview}>
                Discard
              </Button>
              <Button
                variant="primary"
                loading={applying}
                disabled={!preview.rows.length}
                onClick={() => void applyPreview()}
              >
                {replacing ? "Replace roster" : "Add roster"}
              </Button>
            </div>
          </div>
        )}
        {error && (
          <p className={styles.error} role="alert" ref={errorRef} tabIndex={-1}>
            {error}
          </p>
        )}
      </Surface>
    </div>
  );
}
