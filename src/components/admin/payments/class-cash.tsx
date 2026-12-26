"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  classCashOrder,
  MAX_CLASS_ROWS,
  parseClassList,
  type ClassStudent as Student,
} from "@/domain/payments-csv";
import { STUDENT_CSV_COLUMNS, STUDENT_CSV_TEMPLATE } from "@/domain/student-roster-csv";
import { CsvImportGuide } from "../shared/csv-import-guide";
import { paymentAction, UnconfirmedPayment, type CashOrder } from "./api";
import {
  IDENTITY_FIELDS,
  paymentCsvCell,
  money,
  paymentPrivacyNotice,
  type IdentityKey,
  type Payable,
} from "@/domain/payments";
import {
  Button,
  CheckboxField,
  Dialog,
  FileField,
  PendingButton,
  SelectField,
  StatusChip,
  TextareaField,
  useAnnounce,
} from "@/components/admin/ui";

type Row = Student & {
  paid: boolean;
  options: string[];
  quantity: number;
  or: string;
  amount: string;
  reference?: string;
  unconfirmed?: boolean;
  error?: string;
};

const LIST_KEYS: readonly IdentityKey[] = STUDENT_CSV_COLUMNS;

export function ClassCash({
  payable: p,
  onRecorded,
  disabled = false,
  onUnconfirmed,
  onReceiptPending,
}: {
  payable: Payable;
  onRecorded: () => void;
  disabled?: boolean;
  onReceiptPending?: (pending: boolean) => void;
  onUnconfirmed?: (order: CashOrder, resolveRow: (reference?: string) => boolean) => void;
}) {
  const announce = useAnnounce();
  const cashMethods = p.methods.filter((m) => m.kind === "cash");
  const unsupported: string[] = p.identityFields
    .filter(
      (f) => f.required && Object.hasOwn(IDENTITY_FIELDS, f.key) && !LIST_KEYS.includes(f.key),
    )
    .map((f): string => IDENTITY_FIELDS[f.key])
    .concat(p.extraFields.filter((f) => f.required).map((f) => f.label));
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [methodId, setMethodId] = useState(cashMethods[0]?.id ?? "");
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const recording = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [progress, setProgress] = useState("");
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const privacy = paymentPrivacyNotice(p, true);

  const unitFor = (row: Row) => {
    if (p.pricing === "variants") {
      const variant = p.variants.find((v) => v.options.every((o, i) => o === row.options[i]));
      return { variantId: variant?.id ?? "", unitCents: variant?.priceCents ?? 0 };
    }
    return { variantId: "base", unitCents: p.pricing === "fixed" ? p.priceCents : p.minimumCents };
  };
  const pending = (rows ?? []).filter((row) => row.paid && !row.reference && !row.unconfirmed);
  const unconfirmed = (rows ?? []).filter((row) => row.unconfirmed);
  const totalCents = pending.reduce((sum, row) => {
    const order = classCashOrder(p, row);
    return "error" in order ? sum : sum + order.paidCents;
  }, 0);
  const recorded = (rows ?? []).filter((row) => row.reference);
  const failed = pending.filter((row) => row.error);

  function check() {
    const parsed = parseClassList(text);
    setProblems(parsed.problems);
    if (parsed.problems.length || !parsed.students.length) {
      if (!parsed.students.length && !parsed.problems.length)
        setProblems(["Paste at least one student."]);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    const defaults = p.optionGroups.map((g) => g.values[0] ?? "");
    setRows(
      parsed.students.map((student) => {
        const row: Row = {
          ...student,
          paid: false,
          options: defaults,
          quantity: 1,
          or: "",
          amount: "",
        };
        return { ...row, amount: (unitFor(row).unitCents / 100).toFixed(2) };
      }),
    );
    announce(`${parsed.students.length} students loaded. Tick the ones who paid in cash.`);
    requestAnimationFrame(() => summaryRef.current?.focus());
  }

  function patch(index: number, change: Partial<Row>) {
    setRows((old) => {
      if (!old) return old;
      const next = old.slice();
      const merged = { ...next[index]!, ...change, error: undefined };
      if (change.options || change.quantity)
        merged.amount = ((unitFor(merged).unitCents * merged.quantity) / 100).toFixed(2);
      next[index] = merged;
      return next;
    });
  }

  async function record() {
    if (disabled || recording.current || !rows || !pending.length) return;
    const missingOr = pending.filter((row) => !row.or.trim());
    const badAmount = pending.filter((row) => "error" in classCashOrder(p, row));
    if (!attested || missingOr.length || badAmount.length) {
      if (badAmount.length)
        setRows((old) =>
          old
            ? old.map((r) => {
                const order =
                  r.paid && !r.reference && !r.unconfirmed ? classCashOrder(p, r) : null;
                return order && "error" in order ? { ...r, error: order.error } : r;
              })
            : old,
        );
      setProgress(
        !attested
          ? "Confirm the privacy notice for the ticked students first."
          : missingOr.length
            ? `Add the OR / receipt number for ${missingOr.map((row) => row.name).join(", ")}.`
            : `Fix the amount for ${badAmount.map((row) => row.name).join(", ")}.`,
      );
      requestAnimationFrame(() => statusRef.current?.focus());
      return;
    }
    recording.current = true;
    setBusy(true);
    let done = 0;
    let errors = 0;
    let interrupted = false;
    const codes = new Set(recorded.map((row) => row.reference));
    const work = rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.paid && !row.reference && !row.unconfirmed);
    for (const { row, index } of work) {
      setProgress(`Recording ${done + errors + 1} of ${work.length}…`);
      const order = classCashOrder(p, row);
      if ("error" in order) continue;
      const { variantId, unitCents, paidCents } = order;
      const identity = Object.fromEntries(
        p.identityFields
          .filter((f) => LIST_KEYS.includes(f.key))
          .map((f) => [f.key, String(row[f.key as keyof Student] ?? "")]),
      );
      const details: CashOrder = {
        payableId: p.id,
        payableVersion: p.version,
        identity,
        extras: {},
        lines: [{ variantId, quantity: row.quantity, unitCents }],
        methodId,
        paidCents,
        transactionReference: row.or.trim(),
        consent: true,
        website: "",
      };
      try {
        onReceiptPending?.(true);
        const payload = await paymentAction({ action: "cash", payableId: p.id, details });
        // Leaving this collection must also stop the remaining batch.
        if (!active.current) return;
        if (codes.has(payload.submission.reference)) throw new UnconfirmedPayment();
        codes.add(payload.submission.reference);
        onReceiptPending?.(false);
        done++;
        setRows((old) =>
          old
            ? old.map((r, i) =>
                i === index ? { ...r, reference: payload.submission.reference } : r,
              )
            : old,
        );
      } catch (e) {
        if (!active.current) return;
        const uncertain = e instanceof UnconfirmedPayment;
        if (!uncertain) onReceiptPending?.(false);
        const message = uncertain
          ? "Unconfirmed. Check this OR / receipt number in Submissions before recording it again."
          : e instanceof Error
            ? e.message
            : "Could not record this payment.";
        setRows((old) =>
          old
            ? old.map((r, i) =>
                i === index ? { ...r, error: message, unconfirmed: uncertain } : r,
              )
            : old,
        );
        if (uncertain) {
          onUnconfirmed?.(details, (reference) => {
            if (reference && codes.has(reference)) return false;
            patch(index, { reference, unconfirmed: false });
            setProgress("");
            return true;
          });
          interrupted = true;
          break;
        }
        errors++;
      }
    }
    recording.current = false;
    setBusy(false);
    const message = `Recorded ${done} cash ${done === 1 ? "payment" : "payments"}.${errors ? ` ${errors} rejected. Check the row messages.` : ""}${interrupted ? ` Batch paused. One result is unconfirmed. ${work.length - done - errors - 1} not attempted.` : ""}`;
    setProgress(message);
    announce(message);
    requestAnimationFrame(() => statusRef.current?.focus());
    if (done || interrupted) onRecorded();
  }

  function downloadList() {
    if (!rows) return;
    const lines = [
      ["Student ID", "Name", "Program & year", "OR / receipt", "Amount", "PAY code"]
        .map(paymentCsvCell)
        .join(","),
      ...rows
        .filter((row) => row.reference)
        .map((row) =>
          [
            row.studentId,
            row.name,
            [row.program, row.year].filter(Boolean).join(" "),
            row.or,
            row.amount,
            row.reference ?? "",
          ]
            .map(paymentCsvCell)
            .join(","),
        ),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `class-cash-${p.slug}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reset() {
    setRows(null);
    setProblems([]);
    setProgress("");
    setAttested(false);
  }

  const groups = useMemo(() => {
    const names = new Set((rows ?? []).map((r) => [r.program, r.year].filter(Boolean).join(" ")));
    return [...names].filter(Boolean);
  }, [rows]);

  if (!cashMethods.length) return null;
  return (
    <>
      <Button disabled={disabled} onClick={() => setOpen(true)}>
        Class cash list
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
        title={
          rows
            ? `Class cash list${groups.length === 1 ? ` · ${groups[0]}` : ""}`
            : "Record cash for a class"
        }
        size="lg"
        footer={
          rows ? (
            <div className="pay-admin-actions">
              <Button disabled={busy || disabled} onClick={reset}>
                Use another list
              </Button>
              {recorded.length > 0 && (
                <Button disabled={busy} onClick={downloadList}>
                  Download recorded list (CSV)
                </Button>
              )}
              <PendingButton
                pending={busy}
                pendingLabel="Recording"
                onClick={record}
                disabled={disabled || !pending.length}
              >
                {failed.length && pending.length === failed.length
                  ? `Retry ${failed.length} failed`
                  : `Record ${pending.length} cash ${pending.length === 1 ? "payment" : "payments"}`}
              </PendingButton>
            </div>
          ) : (
            <div className="pay-admin-actions">
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={check} disabled={!!unsupported.length}>
                Check list
              </Button>
            </div>
          )
        }
      >
        {!rows ? (
          <div className="pay-admin-stack">
            {unsupported.length ? (
              <p role="alert" className="pay-error">
                This collection asks each payer for {unsupported.join(", ")}. Use Record cash one
                payer at a time.
              </p>
            ) : (
              <p>
                Paste your class list from Excel or Google Sheets, or upload a CSV file. Then tick
                who paid and add each OR number.
              </p>
            )}
            <CsvImportGuide
              csv={STUDENT_CSV_TEMPLATE}
              filename="class-cash-template.csv"
              instructions={`Start with the header below. Student ID and name are required. Program and year are optional unless required by this collection. Up to ${MAX_CLASS_ROWS} students.`}
            />
            <TextareaField
              label="Class list"
              rows={8}
              spellCheck={false}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <FileField
              label="Or upload a CSV file"
              accept=".csv,text/csv"
              maxBytes={500_000}
              onFilesChange={async (files) => {
                const file = files[0];
                if (file) setText(await file.text());
              }}
            />
            {problems.length > 0 && (
              <div role="alert" tabIndex={-1} ref={summaryRef} className="pay-error">
                <p>
                  {problems.length === 1
                    ? "1 row needs fixing."
                    : `${problems.length} rows need fixing.`}
                </p>
                <ul>
                  {problems.slice(0, 20).map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
                {problems.length > 20 && <p>and {problems.length - 20} more</p>}
              </div>
            )}
          </div>
        ) : (
          <div className="pay-admin-stack" aria-busy={busy}>
            <p tabIndex={-1} ref={summaryRef}>
              {rows.length} students · {pending.length} to record · {money(totalCents)} ·{" "}
              {recorded.length} recorded
            </p>
            {unconfirmed.length > 0 && (
              <p role="alert" className="pay-admin-note">
                {unconfirmed.length} unconfirmed. Close this list and search Submissions by receipt
                number. Unconfirmed rows are locked and excluded from retries and downloads.
              </p>
            )}
            {cashMethods.length > 1 && (
              <SelectField
                label="Cash method"
                disabled={busy}
                value={methodId}
                onChange={(e) => setMethodId(e.target.value)}
              >
                {cashMethods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </SelectField>
            )}
            <div className="admin-ui-table-wrap pay-class-table">
              <table>
                <caption className="admin-kit-sr-only">Class cash checklist</caption>
                <thead>
                  <tr>
                    <th scope="col">Paid</th>
                    <th scope="col">Student</th>
                    {p.pricing === "variants" &&
                      p.optionGroups.map((g) => (
                        <th scope="col" key={g.name}>
                          {g.name}
                        </th>
                      ))}
                    <th scope="col">Qty</th>
                    <th scope="col">OR / receipt no.</th>
                    <th scope="col">Amount (PHP)</th>
                    <th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const locked = !!row.reference || !!row.unconfirmed || busy;
                    return (
                      <tr key={row.studentId} className={row.paid ? "is-ticked" : undefined}>
                        <td data-label="Paid">
                          <input
                            type="checkbox"
                            className="pay-class-check"
                            aria-label={`${row.name} paid in cash`}
                            checked={row.paid}
                            disabled={locked}
                            onChange={(e) => patch(index, { paid: e.target.checked })}
                          />
                        </td>
                        <th scope="row">
                          {row.name}
                          <span className="pay-class-meta">
                            {row.studentId}
                            {row.program || row.year
                              ? ` · ${[row.program, row.year].filter(Boolean).join(" ")}`
                              : ""}
                          </span>
                        </th>
                        {p.pricing === "variants" &&
                          p.optionGroups.map((g, gi) => (
                            <td key={g.name} data-label={g.name}>
                              <select
                                aria-label={`${g.name} for ${row.name}`}
                                value={row.options[gi]}
                                disabled={locked || !row.paid}
                                onChange={(e) =>
                                  patch(index, {
                                    options: row.options.map((o, oi) =>
                                      oi === gi ? e.target.value : o,
                                    ),
                                  })
                                }
                              >
                                {g.values.map((value) => (
                                  <option key={value}>{value}</option>
                                ))}
                              </select>
                            </td>
                          ))}
                        <td data-label="Quantity">
                          <input
                            type="number"
                            min={1}
                            max={p.maxQuantity}
                            aria-label={`Quantity for ${row.name}`}
                            value={row.quantity}
                            disabled={locked || !row.paid}
                            onChange={(e) =>
                              patch(index, { quantity: Math.max(1, Number(e.target.value) || 1) })
                            }
                          />
                        </td>
                        <td data-label="OR / receipt no.">
                          <input
                            aria-label={`OR / receipt number for ${row.name}`}
                            value={row.or}
                            maxLength={100}
                            autoComplete="off"
                            disabled={locked || !row.paid}
                            onChange={(e) => patch(index, { or: e.target.value })}
                          />
                        </td>
                        <td data-label="Amount (PHP)">
                          <input
                            inputMode="decimal"
                            aria-label={`Amount received from ${row.name}`}
                            value={row.amount}
                            disabled={locked || !row.paid}
                            onChange={(e) => patch(index, { amount: e.target.value })}
                          />
                        </td>
                        <td data-label="Result">
                          {row.reference ? (
                            <StatusChip tone="success">{row.reference}</StatusChip>
                          ) : row.error ? (
                            <span className="pay-class-error">{row.error}</span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <CheckboxField
              label={`For every ticked student: ${privacy.statement}`}
              checked={attested}
              disabled={busy}
              onChange={(e) => setAttested(e.target.checked)}
            />
            <p className="pay-admin-hint">
              Each ticked student is saved as a Verified cash payment with its own PAY code. Write
              the PAY code on the student&apos;s receipt, or download the recorded list. Turning the
              cash over to the SSC treasurer is recorded in Remittance and close-out.
            </p>
            <p role="status" tabIndex={-1} ref={statusRef}>
              {progress}
            </p>
          </div>
        )}
      </Dialog>
    </>
  );
}
