"use client";

import { useId, useState, useTransition } from "react";
import { Button, Dialog, SelectField, Surface, TextField } from "@/components/admin/ui";
import { formatMoney } from "@/domain/fixture";
import {
  NEGATIVE_PUBLIC_BALANCE,
  PUBLIC_SPENT_NOTE_LIMIT,
  publicAvailableCents,
  type PublicFundsEditor,
} from "@/domain/public-funds";
import { savePublicFundsAction } from "@/server/admin/actions/public-funds";
import type { AdminError } from "@/server/admin/result";
import { formatMoneyInput, parseMoneyCents } from "./finances-lib";

const AMOUNTS = [
  ["openingCents", "Opening funds"],
  ["inflowCents", "Published inflow"],
  ["committedCents", "Semestral Budget"],
] as const;

function draftFrom(funds: PublicFundsEditor) {
  return {
    openingCents: formatMoneyInput(funds.openingCents),
    inflowCents: formatMoneyInput(funds.inflowCents),
    committedCents: formatMoneyInput(funds.committedCents),
    spentOverrideCents: formatMoneyInput(funds.spentOverrideCents),
    spentNote: funds.spentNote ?? "",
    spentMode: funds.spentOverrideCents === null ? "automatic" : "manual",
  };
}

export function PublicFundsPanel({
  funds,
  termLabel,
  termId = funds?.termId,
  retryFunds,
}: {
  funds: PublicFundsEditor | null;
  termLabel: string;
  termId?: string;
  retryFunds?: () => void;
}) {
  return (
    <TermFundsPanel
      key={termId ?? ""}
      funds={funds?.termId === termId ? funds : null}
      termLabel={termLabel}
      retryFunds={retryFunds}
    />
  );
}

// A partial read failure must not remount the editor for the same term.
// The outer key clears this snapshot and its draft when the term changes.
function TermFundsPanel({
  funds,
  termLabel,
  retryFunds,
}: {
  funds: PublicFundsEditor | null;
  termLabel: string;
  retryFunds?: () => void;
}) {
  const [retained, setRetained] = useState(funds);
  if (funds && funds !== retained) setRetained(funds);
  const snapshot = funds ?? retained;
  if (!snapshot)
    return (
      <Surface header={{ title: "Public funds" }}>
        <p className="fin-public-funds__term">{termLabel}</p>
        <p role="status">Public funds could not load. Reload Finances to try again.</p>
        <Button
          type="button"
          variant="secondary"
          onClick={retryFunds ?? (() => window.location.reload())}
        >
          Reload Finances
        </Button>
      </Surface>
    );
  return (
    <FundsEditor
      funds={snapshot}
      termLabel={termLabel}
      unavailable={funds === null}
      retryFunds={retryFunds}
    />
  );
}

// Postgres can issue distinct edit stamps within one JavaScript millisecond.
function newerSnapshot(current: PublicFundsEditor, incoming: PublicFundsEditor) {
  if (current.updatedAt === incoming.updatedAt) return incoming;
  const delta = Date.parse(incoming.updatedAt) - Date.parse(current.updatedAt);
  if (delta !== 0) return delta < 0 ? current : incoming;
  const fraction = (stamp: string) => (stamp.match(/\.(\d+)/)?.[1] ?? "").padEnd(9, "0");
  return fraction(incoming.updatedAt) < fraction(current.updatedAt) ? current : incoming;
}

function FundsEditor({
  funds,
  termLabel,
  unavailable,
  retryFunds,
}: {
  funds: PublicFundsEditor;
  termLabel: string;
  unavailable: boolean;
  retryFunds?: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [latest, setLatest] = useState(funds);
  const [base, setBase] = useState(funds);
  const [draft, setDraft] = useState(() => draftFrom(funds));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<AdminError | null>(null);
  const [success, setSuccess] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  const termNote = <p className="fin-public-funds__term">{termLabel}</p>;

  // Published expenses can change without advancing the funds edit stamp.
  // A delayed route refresh must never roll back a newer save or refresh.
  const [seen, setSeen] = useState(funds);
  if (seen !== funds) {
    setSeen(funds);
    setLatest(newerSnapshot(latest, funds));
  }
  const savedDraft = draftFrom(base);
  const hasLocalEdits = (Object.keys(draft) as (keyof typeof draft)[]).some(
    (field) => draft[field] !== savedDraft[field],
  );
  const versionChanged = latest.updatedAt !== base.updatedAt;
  const staleDraft = versionChanged && hasLocalEdits;
  if (versionChanged && !pending && !hasLocalEdits) {
    setBase(latest);
    setDraft(draftFrom(latest));
    setSuccess(false);
    setError(null);
  }
  const reload =
    unavailable || staleDraft || error?.code === "conflict" || error?.code === "upstream_error";

  const fieldErrors = error?.fieldErrors;
  const manual = draft.spentMode === "manual";
  const opening = parseMoneyCents(draft.openingCents);
  const inflow = parseMoneyCents(draft.inflowCents);
  const budget = parseMoneyCents(draft.committedCents);
  const spent = manual ? parseMoneyCents(draft.spentOverrideCents) : latest.publishedSpentCents;
  const available =
    reload || opening === null || inflow === null || budget === null || spent === null
      ? null
      : publicAvailableCents(opening, inflow, spent, budget);
  const negative = available !== null && available < 0;
  const savedSpent = latest.spentOverrideCents ?? latest.publishedSpentCents;
  const summary = [
    [
      "Available balance",
      publicAvailableCents(
        latest.openingCents,
        latest.inflowCents,
        savedSpent,
        latest.committedCents,
      ),
    ],
    ["Opening funds", latest.openingCents],
    ["Published inflow", latest.inflowCents],
    ["Spent", savedSpent],
    ["Semestral Budget", latest.committedCents],
  ] as const;

  function requestReload() {
    if (hasLocalEdits) {
      setConfirmReload(true);
      return;
    }
    window.location.reload();
  }

  function update(field: keyof ReturnType<typeof draftFrom>, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    if (!reload) setError(null);
    setSuccess(false);
  }

  function submit(form: FormData) {
    if (negative || pending || reload) return;
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      try {
        const result = await savePublicFundsAction(form);
        if (result.ok) {
          setLatest((current) => newerSnapshot(current, result.data));
          setBase(result.data);
          setDraft(draftFrom(result.data));
          setSuccess(true);
        } else {
          setError(result.error);
        }
      } catch {
        setError({
          code: "upstream_error",
          message: "Public funds could not be confirmed. Reload Finances before trying again.",
        });
      }
    });
  }

  return (
    <Surface
      header={{
        title: "Public funds",
        end: (
          <Button
            variant="secondary"
            size="sm"
            aria-expanded={open}
            aria-controls={id}
            disabled={pending}
            onClick={() => setOpen(!open)}
          >
            {open ? "Close editor" : "Edit public funds"}
          </Button>
        ),
      }}
    >
      {termNote}
      {!open && hasLocalEdits ? (
        <p role="status">
          Unsaved edits are kept in the editor.
          {staleDraft ? " The saved amounts have changed." : ""}
        </p>
      ) : null}
      {unavailable ? (
        <>
          <p role="alert">
            Public funds could not load. Any unsaved edits are kept. Retry loading to verify the
            saved amounts.
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={retryFunds ?? requestReload}
          >
            Retry loading public funds
          </Button>
        </>
      ) : open ? null : reload && !staleDraft ? (
        <p role="alert">
          Saved amounts could not be confirmed. Open the editor to reload Finances.
        </p>
      ) : (
        <dl className="fin-public-funds__summary">
          {summary.map(([label, cents]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{formatMoney(cents)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div id={id} hidden={!open}>
        {open ? (
          <form action={submit} noValidate>
            <input type="hidden" name="termId" value={base.termId} />
            <input type="hidden" name="updatedAt" value={base.updatedAt} />
            <fieldset className="fin-public-funds__fields" disabled={pending || unavailable}>
              {AMOUNTS.map(([name, label]) => (
                <TextField
                  key={name}
                  name={name}
                  label={label}
                  value={draft[name]}
                  onChange={(e) => update(name, e.currentTarget.value)}
                  prefix="₱"
                  inputMode="decimal"
                  error={fieldErrors?.[name]}
                  required
                />
              ))}
              <SelectField
                label="Spent mode"
                name="spentMode"
                value={draft.spentMode}
                onChange={(e) => update("spentMode", e.currentTarget.value)}
                error={fieldErrors?.spentMode}
                hint={
                  manual
                    ? "Shows the amount you enter instead of the published total."
                    : "Uses the total of published expenses."
                }
              >
                <option value="automatic">Automatic</option>
                <option value="manual">Manual amount</option>
              </SelectField>
              {manual ? (
                <>
                  <TextField
                    label="Spent"
                    name="spentOverrideCents"
                    value={draft.spentOverrideCents}
                    onChange={(e) => update("spentOverrideCents", e.currentTarget.value)}
                    prefix="₱"
                    inputMode="decimal"
                    error={fieldErrors?.spentOverrideCents}
                    required
                  />
                  <TextField
                    label="Public note"
                    name="spentNote"
                    value={draft.spentNote}
                    onChange={(e) => update("spentNote", e.currentTarget.value)}
                    maxLength={PUBLIC_SPENT_NOTE_LIMIT}
                    error={fieldErrors?.spentNote}
                    hint="Visitors see this note next to Spent."
                    required
                  />
                </>
              ) : (
                <p className="fin-public-funds__total">
                  Published expenses{" "}
                  <strong>
                    {unavailable ? "Unavailable" : formatMoney(latest.publishedSpentCents)}
                  </strong>
                </p>
              )}
            </fieldset>
            <p className="fin-public-funds__total">
              Available balance preview{" "}
              <output aria-label="Available balance preview">
                {available === null ? "Unavailable" : formatMoney(available)}
              </output>
            </p>
            {negative ? <p role="alert">{NEGATIVE_PUBLIC_BALANCE}</p> : null}
            {pending || unavailable ? null : staleDraft ? (
              <p role="alert">
                Public funds changed while you were editing. Your edits are kept. Reload Finances to
                review the latest amounts.
              </p>
            ) : error ? (
              <p role="alert">{error.message}</p>
            ) : null}
            {success && !unavailable ? <p role="status">Public funds saved.</p> : null}
            <div className="fin-public-funds__actions">
              <Button type="submit" variant="primary" disabled={pending || negative || reload}>
                {pending ? "Saving…" : "Save public funds"}
              </Button>
              {reload && !unavailable && !pending ? (
                <Button type="button" variant="secondary" onClick={requestReload}>
                  Reload Finances
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </div>
      <Dialog
        open={confirmReload}
        onOpenChange={setConfirmReload}
        title="Reload and discard your edits?"
        description="Reloading shows the latest saved public funds and clears the edits on this screen."
        initialFocus="cancel"
        size="sm"
        footer={
          <div className="admin-kit-form-actions__buttons">
            <Button
              type="button"
              variant="secondary"
              data-dialog-cancel=""
              onClick={() => setConfirmReload(false)}
            >
              Keep my edits
            </Button>
            <Button type="button" variant="danger" onClick={() => window.location.reload()}>
              Reload and discard changes
            </Button>
          </div>
        }
      >
        <p>Keep your edits here or reload to check what was saved before trying again.</p>
      </Dialog>
    </Surface>
  );
}
