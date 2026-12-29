"use client";
import { useEffect, useRef, useState } from "react";
import { money } from "@/domain/payments";
import {
  effectiveRemittances,
  pendingCloseMessage,
  type EffectiveRemittance,
  type CollectionAuditEvent,
} from "@/domain/payments-up1";
import {
  Button,
  Card,
  Dialog,
  FormActions,
  FormGrid,
  HistoryButton,
  KeyFigures,
  KitEmptyState,
  LoadingRegion,
  MoneyField,
  ReasonDialog,
  ScrollTable,
  StatusChip,
  Surface,
  TextField,
  TextareaField,
  useAnnounce,
} from "@/components/admin/ui";
import { formatManila } from "@/components/payments/format";
import { UnconfirmedPayment } from "./api";
import { collectionAction, useCollection } from "./collection-data";

function closeSnapshot(audit: CollectionAuditEvent[]) {
  const event = audit.find((entry) => entry?.action === "close");
  if (!event) return null;
  const { verifiedCents, remittedCents, varianceCents, reason } = event;
  if (
    verifiedCents === undefined ||
    remittedCents === undefined ||
    ![verifiedCents, remittedCents, varianceCents].every(Number.isSafeInteger) ||
    verifiedCents < 0 ||
    remittedCents < 0 ||
    verifiedCents - remittedCents !== varianceCents
  )
    return null;
  return {
    verifiedCents,
    remittedCents,
    varianceCents,
    reason: typeof reason === "string" ? reason : "",
  };
}

function manilaNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const v = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`;
}

type Draft = { from: string; to: string; amountCents: number | null; at: string; notes: string };

// Only the opaque row key and the reviewed version survive navigation.
// Never serialize the draft or the collection into browser storage.
type Attempt = { key: string; version: number };
type Recovery = Attempt & { ids?: Set<string>; reviewed?: "unchanged" | "other" };
const storageWarning =
  "Cannot check remittance recovery storage. Allow site storage and reload before recording a handover.";
const lockWarning =
  "This browser context cannot coordinate remittance recovery across tabs. Use a supported secure browser or check the original remittance before recording.";

function readAttempt(slot: string): Attempt | null {
  const raw = window.localStorage.getItem(slot);
  if (raw === null) return null;
  const value = JSON.parse(raw);
  if (
    typeof value?.key !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.key) ||
    !Number.isSafeInteger(value.version) ||
    value.version < 1
  )
    throw new Error(storageWarning);
  return { key: value.key, version: value.version };
}

function sameAttempt(a: Attempt | null, b: Attempt | null) {
  return a?.key === b?.key && a?.version === b?.version;
}

type SlotClaim =
  | { ok: true; attempt: Attempt }
  | { ok: false; aborted: true }
  | { ok: false; aborted?: false; conflict: Attempt | null };

function hasRemittanceSlotLock(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.locks?.request === "function";
}

function withRemittanceSlotLock<T>(slot: string, run: () => T): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks && typeof locks.request === "function") {
    return locks.request(slot, () => run());
  }
  try {
    return Promise.resolve(run());
  } catch (error) {
    return Promise.reject(error);
  }
}

function correctionLabel(r: EffectiveRemittance) {
  const last = r.corrections.at(-1);
  return last ? (last.kind === "reversal" ? "Reversed" : "Corrected") : "";
}
function remittanceHistory(r: EffectiveRemittance) {
  let previous = r.originalAmountCents;
  const events = [
    {
      id: r.id,
      label: `Recorded ${money(r.originalAmountCents)}`,
      actor: r.actor,
      at: r.recordedAt,
      reason: null,
    },
    ...r.corrections.map((c) => {
      const label =
        c.kind === "reversal"
          ? `Reversed (was ${money(previous)})`
          : `Corrected from ${money(previous)} to ${money(c.amountCents)}`;
      previous = c.amountCents;
      return { id: c.id, label, actor: c.actor, at: c.recordedAt, reason: c.reason };
    }),
  ];
  return events.reverse();
}
function remittanceOpener(rowId: string) {
  const opener = [
    ...document.querySelectorAll<HTMLElement>(".pay-remit-records [data-row-key]"),
  ].find((el) => el.getAttribute("data-row-key") === rowId && el.offsetParent !== null);
  return (
    document.getElementById("pay-remit-retry") ?? opener ?? document.getElementById("pay-remit-add")
  );
}
function focusRemittance(rowId: string) {
  remittanceOpener(rowId)?.focus();
}

export function Closeout({
  payableId,
  title,
  closedOut,
  onClosed,
  refresh,
}: {
  payableId: string;
  closedOut: boolean;
  title: string;
  onClosed: () => void;
  refresh?: number;
}) {
  const { data, error, loading, reload } = useCollection(payableId, refresh);
  const announce = useAnnounce();
  const interacting = useRef(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  const scope = data?.remittanceScope;
  const slot =
    typeof scope === "string" && /^[a-f0-9]{64}$/.test(scope) ? `fte:remit:v1:${scope}` : null;
  const owner = useRef<object | null>(null);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const storageReady = !!slot && !!data && !storageBlocked;
  const locksAvailable = hasRemittanceSlotLock();
  const canWriteRemittance = storageReady && locksAvailable;
  const [matchNotice, setMatchNotice] = useState("");
  const savedRowId = useRef<string | null>(null);
  const [adding, setAdding] = useState(false),
    [draft, setDraft] = useState<Draft>({ from: "", to: "", amountCents: null, at: "", notes: "" }),
    [initialAt, setInitialAt] = useState(""),
    [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({}),
    [saveError, setSaveError] = useState(""),
    [busy, setBusy] = useState(false),
    [viewingId, setViewingId] = useState<string | null>(null),
    [correcting, setCorrecting] = useState(false),
    [correctedCents, setCorrectedCents] = useState<number | null>(null),
    [correctedNotes, setCorrectedNotes] = useState(""),
    [closing, setClosing] = useState(false),
    [savedNotice, setSavedNotice] = useState("");
  useEffect(() => {
    owner.current = {};
    function restoreAttempt() {
      try {
        const stored = slot ? readAttempt(slot) : null;
        setRecovery(stored);
        setStorageBlocked(false);
      } catch {
        setStorageBlocked(true);
      }
    }
    function onStorage(event: StorageEvent) {
      if (event.key !== slot) return;
      if (event.newValue) restoreAttempt();
      else setRecovery(null);
    }
    restoreAttempt();
    window.addEventListener("storage", onStorage);
    return () => {
      owner.current = null;
      window.removeEventListener("storage", onStorage);
    };
  }, [slot, payableId]);
  useEffect(() => {
    if (!restore.current || loading || busy) return;
    restore.current = false;
    if (document.activeElement === document.body) {
      (retryButton.current ?? addButton.current)?.focus();
    }
  }, [loading, error, busy, adding, data, storageBlocked]);
  async function retry() {
    if (interacting.current || loading) return;
    interacting.current = true;
    const wasFocused = !!retryButton.current && retryButton.current.matches(":focus");
    try {
      const current = await reload();
      if (current) {
        restore.current = wasFocused;
        setSavedNotice("");
        if (wasFocused) {
          await Promise.resolve();
          if (document.activeElement === document.body) addButton.current?.focus();
        }
      }
    } finally {
      interacting.current = false;
    }
  }
  const retryControl = (
    <Button
      id="pay-remit-retry"
      ref={retryButton}
      size="sm"
      aria-disabled={loading}
      onClick={() => void retry()}
    >
      Retry
    </Button>
  );
  if (error && !data)
    return (
      <div role="alert" className="adm-state adm-state--error">
        <p>Could not load remittance records. Check your connection and try again.</p>
        {retryControl}
        {loading && <p role="status">Checking records…</p>}
      </div>
    );
  if (!data) return <LoadingRegion label="Loading remittance records" />;
  const {
    verifiedCents: verified,
    remittedCents: turned,
    varianceCents: difference,
    pendingCount: pending,
  } = data;
  const closed = closedOut || !!data.payable.closedOutAt;
  const snapshot = closeSnapshot(data.audit);
  const rows = effectiveRemittances(data.remittances, data.remittanceCorrections);
  const viewing = rows.find((r) => r.id === viewingId) ?? null;
  function openCorrection(r: EffectiveRemittance) {
    setCorrectedCents(r.amountCents);
    setCorrectedNotes(r.notes);
    setCorrecting(true);
  }
  const dirty =
    !!draft.from.trim() ||
    !!draft.to.trim() ||
    draft.amountCents !== null ||
    !!draft.notes.trim() ||
    draft.at !== initialAt;
  const uncertain =
    recovery &&
    !(locksAvailable && recovery.reviewed === "unchanged" && recovery.version === data.version)
      ? recovery
      : null;
  async function retire(attempt: Attempt) {
    if (!slot) return false;
    const active = owner.current;
    try {
      const outcome = await withRemittanceSlotLock<
        | { retired: true }
        | { retired: false; aborted: true }
        | { retired: false; aborted?: false; stored: Attempt }
      >(slot, () => {
        if (active !== owner.current) return { retired: false, aborted: true } as const;
        const stored = readAttempt(slot);
        if (stored && !sameAttempt(stored, attempt)) {
          return { retired: false, stored };
        }
        if (stored) window.localStorage.removeItem(slot);
        return { retired: true };
      });
      if (!outcome.retired) {
        if (outcome.aborted) return false;
        if (active !== owner.current) return false;
        setRecovery(outcome.stored);
        setAdding(false);
        return false;
      }
      if (active !== owner.current) return false;
      setRecovery(null);
      return true;
    } catch {
      if (active !== owner.current) return false;
      setStorageBlocked(true);
      setSaveError(storageWarning);
      return false;
    }
  }
  // A read never retries the write. Compare original rows before corrections.
  async function checkOriginal() {
    if (!uncertain || !storageReady || interacting.current || loading) return;
    const active = owner.current;
    interacting.current = true;
    setBusy(true);
    try {
      const latest = await reload(uncertain.version);
      if (active !== owner.current || (latest && latest.remittanceScope !== scope)) return;
      if (!latest) {
        setSaveError(
          "Couldn’t check the original remittance. Don’t save again. Check your connection and retry the check.",
        );
        return;
      }
      const matches = latest.remittances.filter((row) => row.id === uncertain.key);
      const row = matches[0];
      const ids = uncertain.ids;
      if (
        latest.version > uncertain.version &&
        matches.length === 1 &&
        (!ids ||
          (!ids.has(row.id) &&
            row.amountCents === draft.amountCents &&
            row.from === draft.from.trim() &&
            row.to === draft.to.trim() &&
            Date.parse(row.at) === Date.parse(draft.at + ":00+08:00") &&
            row.notes === draft.notes.trim()))
      ) {
        if (!(await retire(uncertain))) return;
        setAdding(false);
        setMatchNotice(
          "A matching remittance was found. Review the record and any corrections before recording another handover.",
        );
        restore.current = !!saveButton.current?.matches(":focus");
      } else if (
        !matches.length &&
        latest.version === uncertain.version &&
        (!ids ||
          (latest.remittances.length === ids.size &&
            latest.remittances.every((row) => ids.has(row.id))))
      ) {
        // The first request might still be in flight. Reuse its key and CAS version.
        setRecovery({ ...uncertain, reviewed: "unchanged" });
        setSaveError(
          locksAvailable
            ? "The records are unchanged. Review the original handover before deciding whether to save again."
            : "The records are unchanged. Check the original remittance again or reconcile with the treasurer before recording in a supported browser.",
        );
      } else {
        // Once the version advances an absent key can no longer commit at the old version.
        setRecovery({
          ...uncertain,
          reviewed: !matches.length && latest.version > uncertain.version ? "other" : undefined,
        });
        setSaveError(
          "The collection changed. Check the records and any corrections with the treasurer before recording anything else.",
        );
      }
    } finally {
      interacting.current = false;
      setBusy(false);
    }
  }
  async function acknowledgeOther() {
    if (!uncertain || interacting.current || busy || loading || error || !storageReady) return;
    const active = owner.current;
    interacting.current = true;
    setBusy(true);
    try {
      if (!(await retire(uncertain)) || active !== owner.current) return;
      setSaveError("Review the original handover before saving.");
    } finally {
      interacting.current = false;
      setBusy(false);
    }
  }
  const acknowledge = uncertain?.reviewed === "other" && (
    <Button
      disabled={busy || loading || error || !storageReady}
      onClick={() => void acknowledgeOther()}
    >
      I reviewed the other records
    </Button>
  );
  function openAdd() {
    if (uncertain) {
      setAdding(true);
      return;
    }
    if (!canWriteRemittance) return;
    setMatchNotice("");
    savedRowId.current = null;
    const at = manilaNow();
    setInitialAt(at);
    setDraft({ from: "", to: "", amountCents: null, at, notes: "" });
    setErrors({});
    setSaveError("");
    setAdding(true);
  }
  async function save() {
    if (
      interacting.current ||
      uncertain ||
      busy ||
      error ||
      loading ||
      !data ||
      !slot ||
      !storageReady
    )
      return;
    if (!hasRemittanceSlotLock()) {
      setSaveError(lockWarning);
      return;
    }
    const next: typeof errors = {};
    if (!draft.from.trim()) next.from = "Enter who turned over the money.";
    if (!draft.to.trim()) next.to = "Enter who received it.";
    if (!draft.amountCents || draft.amountCents < 1)
      next.amountCents = "Enter at least ₱0.01 with at most two decimal places.";
    if (!draft.at) next.at = "Choose the date and time.";
    else if (Date.parse(`${draft.at}:00+08:00`) > Date.now())
      next.at = "The date can't be in the future.";
    setErrors(next);
    if (Object.keys(next).length) {
      const first = Object.keys(next)[0];
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(
            `[data-remit-field="${first}"] input, [data-remit-field="${first}"] textarea`,
          )
          ?.focus(),
      );
      return;
    }
    const active = owner.current;
    interacting.current = true;
    setBusy(true);
    setSaveError("");
    try {
      let claim: SlotClaim;
      try {
        claim = await withRemittanceSlotLock<SlotClaim>(slot, () => {
          if (active !== owner.current) return { ok: false, aborted: true };
          const stored = readAttempt(slot);
          if (!sameAttempt(stored, recovery)) {
            return { ok: false, conflict: stored ?? recovery };
          }
          const claimed = stored ?? { key: crypto.randomUUID(), version: data.version };
          if (!stored) window.localStorage.setItem(slot, JSON.stringify(claimed));
          if (!sameAttempt(readAttempt(slot), claimed)) throw new Error(storageWarning);
          return { ok: true, attempt: claimed };
        });
      } catch {
        if (active !== owner.current) return;
        setSaveError(storageWarning);
        return;
      }
      if (!claim.ok) {
        if (claim.aborted) return;
        if (active !== owner.current) return;
        setRecovery(claim.conflict);
        setSaveError("Another window changed this handover. Check the original remittance first.");
        setAdding(false);
        return;
      }
      if (active !== owner.current) return;
      const attempt = claim.attempt;
      try {
        await collectionAction(payableId, attempt.version, "remittance", {
          remittanceKey: attempt.key,
          remittanceScope: scope,
          remittance: {
            from: draft.from.trim(),
            to: draft.to.trim(),
            amountCents: draft.amountCents,
            at: `${draft.at}:00+08:00`,
            notes: draft.notes.trim(),
          },
        });
        if (active !== owner.current) return;
        await retire(attempt);
        if (active !== owner.current) return;
        setAdding(false);
        setDraft({ from: "", to: "", amountCents: null, at: "", notes: "" });
        setInitialAt("");
        savedRowId.current = attempt.key;
        const message = `Remittance of ${money(draft.amountCents ?? 0)} recorded.`;
        const refreshed = await reload(data.version + 1);
        if (active !== owner.current || (refreshed && refreshed.remittanceScope !== scope)) return;
        setSavedNotice(refreshed ? "" : message);
        announce(message);
        // A failed refresh leaves Add disabled. Keep the read-only retry reachable.
        requestAnimationFrame(() => {
          if (
            document.activeElement === document.body ||
            document.activeElement === addButton.current
          )
            focusRemittance(attempt.key);
        });
      } catch (e) {
        if (active !== owner.current) return;
        if (e instanceof UnconfirmedPayment || recovery) {
          setRecovery({
            ...attempt,
            ids: new Set(data.remittances.map((row) => row.id)),
          });
          setSaveError(
            "The save could not be confirmed. Don’t record it again. Check the original remittance first.",
          );
        } else if (await retire(attempt))
          setSaveError(e instanceof Error ? e.message : "Couldn't save the record.");
      }
    } finally {
      interacting.current = false;
      setBusy(false);
    }
  }
  const field = (key: keyof Draft) => ({ "data-remit-field": key });
  return (
    <div className="pay-admin-stack">
      {matchNotice && <p role="status">{matchNotice}</p>}
      {!storageReady && (
        <p role="status">{slot ? storageWarning : "Reload to enable remittance recording."}</p>
      )}
      {storageReady && !locksAvailable && <p role="status">{lockWarning}</p>}
      {recovery && !adding && (
        <div role="alert">
          <p>
            {saveError ||
              "The previous save could not be confirmed. Check the original remittance before adding another."}
          </p>
          {uncertain && !uncertain.ids && (
            <Button
              ref={saveButton}
              aria-disabled={loading || busy || !storageReady}
              onClick={() => void checkOriginal()}
            >
              Check original remittance
            </Button>
          )}
          {acknowledge}
        </div>
      )}
      {error && (
        <div role="alert" className="pay-admin-note pay-admin-note--locked pay-admin-refresh">
          <p>{savedNotice} Couldn&apos;t refresh. Totals and records may be out of date.</p>
          {retryControl}
          {loading && <p role="status">Checking records…</p>}
        </div>
      )}
      {closed && (
        <>
          <section aria-label="Close-out snapshot" className="pay-admin-note">
            <h3>Close-out snapshot</h3>
            {snapshot ? (
              <>
                <p>
                  Verified order value {money(snapshot.verifiedCents)} · Recorded as turned over{" "}
                  {money(snapshot.remittedCents)} · Difference {money(snapshot.varianceCents)}
                </p>
                {snapshot.reason && <p>Reason: {snapshot.reason}</p>}
              </>
            ) : (
              <p>Close-out totals unavailable. Check the audit record.</p>
            )}
          </section>
          <h3>Current totals including later remittances and corrections</h3>
        </>
      )}
      <KeyFigures
        items={[
          { label: "Verified order value", value: money(verified) },
          { label: "Recorded as turned over", value: money(turned) },
          {
            label: "Difference",
            value: money(difference),
            ...(difference !== 0 ? { tone: "danger" as const } : {}),
          },
        ]}
      />
      <p className="pay-admin-hint">Order values, not bank balances.</p>
      <div className="pay-remit-records">
        <Surface
          label="Remittance records"
          variant="list"
          header={{
            title: `Remittance records (${rows.length})`,
            end: (
              <Button
                ref={addButton}
                id="pay-remit-add"
                variant="primary"
                disabled={
                  !storageReady ||
                  (!!uncertain && !uncertain.ids) ||
                  (!uncertain && (!canWriteRemittance || error)) ||
                  loading ||
                  busy
                }
                onClick={openAdd}
              >
                {uncertain?.ids ? "Review original handover" : "Add remittance"}
              </Button>
            ),
          }}
        >
          <ScrollTable
            caption="Remittance records"
            rows={rows}
            rowKey={(r) => r.id}
            rowLabel={(r) => `Open remittance of ${money(r.amountCents)} on ${formatManila(r.at)}`}
            onRowOpen={(r) => setViewingId(r.id)}
            columns={[
              { key: "at", header: "Date", render: (r) => formatManila(r.at) },
              { key: "from", header: "Turned over by", render: (r) => r.from },
              { key: "to", header: "Received by", render: (r) => r.to },
              {
                key: "amount",
                header: "Amount",
                align: "end",
                render: (r) => (
                  <>
                    {money(r.amountCents)}
                    {r.corrections.length > 0 && (
                      <>
                        {" "}
                        <StatusChip tone="muted">{correctionLabel(r)}</StatusChip>
                      </>
                    )}
                  </>
                ),
              },
              {
                key: "notes",
                header: "Notes",
                render: (r) => (r.notes.length > 60 ? `${r.notes.slice(0, 60)}…` : r.notes),
              },
              { key: "actor", header: "Recorded by", render: (r) => r.actor },
            ]}
            mobile={{
              primary: (r) => `${money(r.amountCents)} · ${formatManila(r.at)}`,
              meta: (r) =>
                `${r.from} → ${r.to}${r.corrections.length ? ` · ${correctionLabel(r)}` : ""}`,
            }}
            emptyState={
              <KitEmptyState
                variant="true-empty"
                embedded
                title="No remittance records yet"
                body="Add a record each time collected money is turned over."
              />
            }
          />
        </Surface>
      </div>
      {!closed && (
        <Card title="Close out this collection" className="pay-admin-closeout-card">
          <p>
            Closing out locks this collection. New payments are refused, and any later change needs
            a correction with a reason. This does not add anything to Finances.
          </p>
          {pending > 0 ? (
            <p className="pay-admin-hint">{pendingCloseMessage(pending)}</p>
          ) : (
            <Button
              variant="danger"
              disabled={error || loading || busy}
              onClick={() => setClosing(true)}
            >
              Close out collection…
            </Button>
          )}
        </Card>
      )}
      <Dialog
        open={adding}
        onOpenChange={(next) => {
          if (!busy) setAdding(next);
          // The native close event restores the old Add opener after the exit
          // animation. Restore the saved row after that event as well as reload.
          if (!next && savedRowId.current)
            requestAnimationFrame(() => {
              if (savedRowId.current) focusRemittance(savedRowId.current);
            });
        }}
        returnFocus={() => (savedRowId.current ? remittanceOpener(savedRowId.current) : null)}
        title="Add remittance record"
        size="md"
        footer={
          <FormActions
            dirty={adding && dirty && !uncertain}
            saving={busy}
            onCancel={() => setAdding(false)}
          >
            <Button
              ref={saveButton}
              variant="primary"
              disabled={!storageReady || (!uncertain && (!canWriteRemittance || error))}
              aria-disabled={busy || loading}
              onClick={() => void (uncertain ? checkOriginal() : save())}
            >
              {uncertain ? "Check original remittance" : "Save record"}
            </Button>
          </FormActions>
        }
      >
        <div className="pay-admin-stack">
          {Object.keys(errors).length > 0 && (
            <p role="alert" className="pay-error">
              Fix the highlighted fields, then save again.
            </p>
          )}
          {busy && (
            <p role="status">
              {uncertain ? "Checking the original remittance…" : "Saving record…"}
            </p>
          )}
          <FormGrid pairs>
            <div {...field("from")}>
              <TextField
                label="Turned over by"
                disabled={busy || !!uncertain}
                required
                maxLength={120}
                value={draft.from}
                error={errors.from}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </div>
            <div {...field("to")}>
              <TextField
                label="Received by"
                disabled={busy || !!uncertain}
                required
                maxLength={120}
                hint="Name and role, for example Treasurer A. Reyes"
                value={draft.to}
                error={errors.to}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              />
            </div>
            <div {...field("amountCents")}>
              <MoneyField
                label="Amount"
                disabled={busy || !!uncertain}
                required
                minCents={1}
                maxCents={100_000_000}
                valueCents={draft.amountCents}
                error={errors.amountCents}
                // MoneyField only emits accepted edits. Invalidate the previous amount first.
                onChangeCapture={() => setDraft((d) => ({ ...d, amountCents: null }))}
                onCentsChange={(cents) => setDraft((d) => ({ ...d, amountCents: cents }))}
              />
            </div>
            <div {...field("at")}>
              <TextField
                type="datetime-local"
                disabled={busy || !!uncertain}
                label="Date and time"
                required
                hint="Manila time"
                value={draft.at}
                error={errors.at}
                onChange={(e) => setDraft({ ...draft, at: e.target.value })}
              />
            </div>
          </FormGrid>
          <div {...field("notes")}>
            <TextareaField
              label="Reference or notes"
              disabled={busy || !!uncertain}
              maxLength={500}
              hint="Official receipt number, deposit slip, or where the cash is kept"
              value={draft.notes}
              error={errors.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            />
          </div>
          {acknowledge}
          {saveError && (
            <p role="alert" className="pay-error">
              {saveError}
            </p>
          )}
        </div>
      </Dialog>
      <Dialog
        open={!!viewing && !correcting}
        onOpenChange={(next) => !next && !correcting && setViewingId(null)}
        title="Remittance record"
        size="md"
        history={
          viewing && (
            <HistoryButton
              entityKind="remittance"
              entityId={`${viewing.id}:${viewing.corrections.length}`}
              load={async () => remittanceHistory(viewing)}
            />
          )
        }
        destructive={
          viewing && (
            <Button
              variant="danger-ghost"
              disabled={error || loading || busy}
              onClick={() => openCorrection(viewing)}
            >
              Correct record…
            </Button>
          )
        }
      >
        {viewing && (
          <dl className="pay-admin-detail">
            {[
              ["Date", formatManila(viewing.at)],
              ["Turned over by", viewing.from],
              ["Received by", viewing.to],
              ["Amount", money(viewing.amountCents)],
              ...(viewing.corrections.length
                ? [["Originally recorded", money(viewing.originalAmountCents)]]
                : []),
              ["Reference or notes", viewing.notes || "None"],
              ["Recorded by", `${viewing.actor} · ${formatManila(viewing.recordedAt)}`],
            ].map(([k, v]) => (
              <div className="pay-admin-definition" key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Dialog>
      <ReasonDialog
        key={viewingId}
        pending={busy}
        open={correcting && !!viewing}
        onOpenChange={setCorrecting}
        tone="primary"
        title="Correct this record"
        confirmLabel="Save correction"
        minLength={10}
        maxLength={500}
        summary={
          viewing && (
            <div className="pay-admin-stack">
              <p>
                Currently {money(viewing.amountCents)}. The original record stays in history. Set
                the amount to ₱0.00 to reverse a record made by mistake.
              </p>
              <MoneyField
                label="Corrected amount"
                disabled={busy}
                required
                minCents={0}
                maxCents={100_000_000}
                valueCents={correctedCents}
                onChangeCapture={() => setCorrectedCents(null)}
                onCentsChange={setCorrectedCents}
              />
              <TextareaField
                label="Reference or notes"
                disabled={busy}
                maxLength={500}
                value={correctedNotes}
                onChange={(e) => setCorrectedNotes(e.target.value)}
              />
            </div>
          )
        }
        onConfirm={async (reason) => {
          if (!viewing || error || loading)
            return { ok: false, error: "Reload and review the record first." };
          if (correctedCents === null)
            return { ok: false, error: "Enter the corrected amount, or ₱0.00 to reverse it." };
          if (correctedCents === viewing.amountCents && correctedNotes.trim() === viewing.notes)
            return { ok: false, error: "Change the amount or the notes, or cancel." };
          try {
            setBusy(true);
            await collectionAction(payableId, data.version, "correct_remittance", {
              correction: {
                correctsId: viewing.id,
                amountCents: correctedCents,
                notes: correctedNotes.trim(),
                reason,
              },
            });
            const message =
              correctedCents === 0
                ? "Remittance record reversed."
                : `Remittance record corrected to ${money(correctedCents)}.`;
            const refreshed = await reload(data.version + 1);
            setSavedNotice(refreshed ? "" : message);
            if (!refreshed) setViewingId(null);
            setCorrecting(false);
            announce(message);
            return { ok: true };
          } catch (e) {
            return {
              ok: false,
              error: e instanceof Error ? e.message : "Couldn't save the correction.",
            };
          } finally {
            setBusy(false);
          }
        }}
      />
      <ReasonDialog
        pending={busy}
        open={closing}
        onOpenChange={(next) => {
          setClosing(next);
          // Native dialog focus restoration can follow the refreshed banner's
          // effect. Reapply its destination after that close event as well.
          if (!next && closed)
            requestAnimationFrame(() =>
              document.querySelector<HTMLElement>(".pay-admin-note--locked")?.focus(),
            );
        }}
        tone="danger"
        title={`Close out ${title}?`}
        confirmLabel="Close out collection"
        minLength={10}
        maxLength={1000}
        summary={
          <>
            <p>
              Verified order value {money(verified)} · Recorded as turned over {money(turned)} ·
              Difference {money(difference)}
            </p>
            {difference !== 0 && (
              <p role="note">
                The amounts don&apos;t match. Explain the difference in the reason below.
              </p>
            )}
            {rows.length === 0 && (
              <p>No remittance records yet. You can still close out, but add a reason.</p>
            )}
          </>
        }
        onConfirm={async (reason) => {
          try {
            setBusy(true);
            // Submission decisions can change totals without advancing the roster version.
            const current = await reload();
            if (!current)
              return {
                ok: false,
                error: "Couldn’t check current totals. Check again before closing.",
              };
            if (current.payable.closedOutAt || current.pendingCount > 0) {
              setClosing(false);
              if (current.payable.closedOutAt) onClosed();
              announce(
                current.payable.closedOutAt
                  ? "Collection already closed."
                  : pendingCloseMessage(current.pendingCount),
              );
              return { ok: false, error: "Review the current collection." };
            }
            if (
              current.version !== data.version ||
              current.payable.version !== data.payable.version ||
              current.verifiedCents !== verified ||
              current.remittedCents !== turned ||
              current.varianceCents !== difference ||
              difference !== verified - turned
            )
              return {
                ok: false,
                error:
                  "The collection changed. Review the updated totals and reason before confirming again.",
              };
            await collectionAction(payableId, data.version, "close", {
              reason,
              expectedPayableVersion: data.payable.version,
              expectedVerifiedCents: verified,
              expectedRemittedCents: turned,
            });
            setClosing(false);
            setSavedNotice((await reload(data.version + 1)) ? "" : "Collection closed out.");
            announce("Collection closed out.");
            onClosed();
            return { ok: true };
          } catch (e) {
            // A correction may have landed after the preflight. Refresh the
            // summary for review, keeping the reason and never replaying a POST.
            const latest = await reload();
            if (latest?.payable.closedOutAt) {
              setClosing(false);
              announce("Collection already closed.");
              onClosed();
            }
            return { ok: false, error: e instanceof Error ? e.message : "Couldn't close out." };
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
