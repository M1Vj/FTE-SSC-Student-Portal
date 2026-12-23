"use client";
import { useState } from "react";
import { Button, Dialog, TextField, TextareaField } from "@/components/admin/ui";
import type { PaymentSubmission } from "@/domain/payments";
import { paymentAction, paymentRead } from "./api";

export function StaleHolds({
  payableId,
  onReleased,
  open: controlledOpen,
  onOpenChange,
}: {
  payableId: string;
  onReleased: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : localOpen;
  const setOpen = (value: boolean) => (controlled ? onOpenChange?.(value) : setLocalOpen(value));
  const [days, setDays] = useState("3"),
    [reason, setReason] = useState("");
  const [rows, setRows] = useState<PaymentSubmission[]>([]),
    [selected, setSelected] = useState<string[]>([]);
  const [loadedDays, setLoadedDays] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function load() {
    setBusy(true);
    setMessage("");
    setRows([]);
    setSelected([]);
    setLoadedDays("");
    try {
      const data = await paymentRead(new URLSearchParams({ payableId, staleDays: days }));
      setRows(data.submissions);
      setLoadedDays(days);
      setMessage(
        data.submissions.length
          ? `${data.submissions.length} pending ${data.submissions.length === 1 ? "submission" : "submissions"} older than ${days} days found.`
          : `No pending submissions older than ${days} days.`,
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not load holds.");
    } finally {
      setBusy(false);
    }
  }
  async function release() {
    if (busy || days !== loadedDays) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await paymentAction({
        action: "release_stale",
        payableId,
        days: Number(days),
        reason,
        selected: rows
          .filter((s) => selected.includes(s.id))
          .map((s) => ({ id: s.id, version: s.version })),
      });
      setMessage(
        `${result.released} holds released. Selected submissions were rejected and audited. No money was returned.`,
      );
      setRows([]);
      setSelected([]);
      setLoadedDays("");
      onReleased();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "Outcome unknown. Reload holds before trying again.",
      );
      setLoadedDays("");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {!controlled && <Button onClick={() => setOpen(true)}>Release stale holds</Button>}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
        title="Release stale holds"
        size="lg"
        footer={
          <Button
            variant="primary"
            disabled={busy || !selected.length || days !== loadedDays || reason.trim().length < 5}
            onClick={release}
          >
            Reject selected and release stock
          </Button>
        }
      >
        <div className="pay-admin-stack" aria-busy={busy}>
          <p>
            Pending holds never expire automatically. Check payment activity and contact payers
            before rejecting possibly paid claims. This action releases stock and student allowance;
            it keeps the proof and audit history.
          </p>
          <TextField
            label="Pending longer than (days)"
            type="number"
            min={1}
            max={3650}
            value={days}
            disabled={busy}
            onChange={(e) => {
              setDays(e.target.value);
              setSelected([]);
            }}
          />
          <Button className="pay-add-action" disabled={busy} onClick={load}>
            Find stale pending submissions
          </Button>
          <p>
            Up to 100 oldest pending submissions per batch. Only checked rows are released. Reload
            to review the next batch.
          </p>
          {rows.map((s) => (
            <label key={s.id} className="pay-hold-row">
              <input
                type="checkbox"
                disabled={busy || days !== loadedDays}
                checked={selected.includes(s.id)}
                onChange={(e) =>
                  setSelected((old) =>
                    e.target.checked ? [...old, s.id] : old.filter((id) => id !== s.id),
                  )
                }
              />
              <span>
                {s.reference} · {s.identity.name} · {s.quantity} items ·{" "}
                {new Date(s.createdAt).toLocaleString("en-PH")}
              </span>
            </label>
          ))}
          <TextareaField
            label="Reason for releasing selected holds"
            value={reason}
            maxLength={900}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
          />
          <p role="status" aria-live="polite" aria-atomic="true">
            {message}
          </p>
        </div>
      </Dialog>
    </>
  );
}
