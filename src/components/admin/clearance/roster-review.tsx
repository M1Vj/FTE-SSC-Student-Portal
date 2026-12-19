"use client";
import { useState, useRef } from "react";
import type {
  RosterPreviewInput,
  RosterResolution,
  previewScopedRoster,
} from "../../../server/clearance/roster-preview";

type Preview = Awaited<ReturnType<typeof previewScopedRoster>>;
/** Unmounted synthetic harness. No file upload, real directory, save or import action.
 * Key this component by authenticated session and term before any future integration. */
export function SyntheticRosterReview({
  preview,
}: {
  preview(input: RosterPreviewInput): Promise<Preview>;
}) {
  const [result, setResult] = useState<Preview | null>(null);
  const [decisions, setDecisions] = useState<RosterResolution[]>([]);
  const [row, setRow] = useState(1);
  const [studentId, setStudentId] = useState("");
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const source = {
    termId: "synthetic-term",
    rows: [
      { name: "Synthetic Student A" },
      { name: "Synthetic Student B", studentId: "SYN-2" },
      { name: "Synthetic Student B", studentId: "SYN-2" },
    ],
  };
  async function run(next: RosterResolution[], reset = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await preview({
        ...source,
        resolutions: next,
        expectedSourceDigest: reset ? undefined : result?.sourceDigest,
      });
      if (response.mode !== "preview_only" || response.termId !== source.termId)
        throw new Error("Invalid preview");
      setResult(response);
      setDecisions(next);
    } catch {
      // Never leave an older successful preview looking current after a denied/stale request.
      setResult(null);
      setDecisions([]);
      setError(
        "Preview unavailable or stale. Start a fresh preview and review all decisions again.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function decide(action: RosterResolution["action"]) {
    const next = {
      row,
      action,
      studentId: action === "correct_id" ? studentId : undefined,
      reason,
      evidenceReference: evidence,
    };
    void run([...decisions.filter((d) => d.row !== row), next]);
  }
  return (
    <section aria-labelledby="synthetic-roster-heading" aria-busy={busy}>
      <h2 id="synthetic-roster-heading">Synthetic roster review</h2>
      <p>
        Practice only. These are invented students. No student records are imported or changed. A
        candidate is not a verified identity, attendance record, payment or clearance decision.
      </p>
      <button type="button" disabled={busy} onClick={() => void run([], true)}>
        Start fresh preview
      </button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p role="status">
            {result.candidateCount} candidates; {result.unresolvedCount} need review;{" "}
            {result.excludedRows.length} excluded from this preview.
          </p>
          <table>
            <caption>Original synthetic source rows</caption>
            <thead>
              <tr>
                <th scope="col">Row</th>
                <th scope="col">Source name</th>
                <th scope="col">Original ID</th>
                <th scope="col">Review outcome</th>
              </tr>
            </thead>
            <tbody>
              {result.baseline.map((original) => {
                const current = result.reviewed.find((item) => item.row === original.row);
                return (
                  <tr key={original.row}>
                    <th scope="row">{original.row}</th>
                    <td>{original.input.name}</td>
                    <td>{original.input.studentId || "Missing"}</td>
                    <td>
                      {current
                        ? `${current.normalizedId || "No valid ID"}: ${current.problems.join(", ") || "Candidate only"}`
                        : "Explicitly excluded"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <fieldset disabled={busy}>
            <legend>Review a source row</legend>
            <label>
              Source row
              <select
                value={row}
                onChange={(event) => {
                  setRow(Number(event.target.value));
                  setStudentId("");
                  setReason("");
                  setEvidence("");
                }}
              >
                {result.baseline.map((item) => (
                  <option key={item.row} value={item.row}>
                    Row {item.row}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Correct student ID
              <input
                value={studentId}
                maxLength={64}
                onChange={(event) => setStudentId(event.target.value)}
              />
            </label>
            <label>
              Reason
              <textarea
                value={reason}
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <label>
              Identity evidence reference
              <input
                value={evidence}
                maxLength={200}
                onChange={(event) => setEvidence(event.target.value)}
              />
            </label>
            <p>
              Never choose an ID by name alone. Confirm the ID using an authorized source. Excluding
              a duplicate retains the original row and explanation. Blank signatures do not mean
              absence.
            </p>
            <button
              type="button"
              disabled={!studentId.trim() || !reason.trim() || !evidence.trim()}
              onClick={() => decide("correct_id")}
            >
              Preview ID correction
            </button>
            <button
              type="button"
              disabled={!reason.trim() || !evidence.trim()}
              onClick={() => decide("exclude")}
            >
              Preview row exclusion
            </button>
            <button
              type="button"
              disabled={!decisions.some((item) => item.row === row)}
              onClick={() => void run(decisions.filter((item) => item.row !== row))}
            >
              Undo row decision
            </button>
          </fieldset>
        </>
      )}
    </section>
  );
}
