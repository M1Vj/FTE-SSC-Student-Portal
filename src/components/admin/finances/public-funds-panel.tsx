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
}: {
  funds: PublicFundsEditor | null;
  termLabel: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(funds);
  const [seenVersion, setSeenVersion] = useState(funds?.updatedAt);
  const [draft, setDraft] = useState(() => (funds ? draftFrom(funds) : null));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<AdminError | null>(null);
  const [success, setSuccess] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  const termNote = <p className="fin-public-funds__term">{termLabel}</p>;

  if (!funds || !saved || !draft)
    return (
      <Surface header={{ title: "Public funds" }}>
        {termNote}
        <p role="status">Public funds could not load. Reload Finances to try again.</p>
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
          Reload Finances
        </Button>
      </Surface>
    );

  const fieldErrors = error?.fieldErrors;
  const manual = draft.spentMode === "manual";
  const opening = parseMoneyCents(draft.openingCents);
  const inflow = parseMoneyCents(draft.inflowCents);
  const budget = parseMoneyCents(draft.committedCents);
  const spent = manual ? parseMoneyCents(draft.spentOverrideCents) : funds.publishedSpentCents;
  const available =
    opening === null || inflow === null || budget === null || spent === null
      ? null
      : publicAvailableCents(opening, inflow, spent, budget);
  const negative = available !== null && available < 0;
  const savedDraft = draftFrom(saved);
  const savedSpent = saved.spentOverrideCents ?? funds.publishedSpentCents;
  const summary = [
    [
      "Available balance",
      publicAvailableCents(saved.openingCents, saved.inflowCents, savedSpent, saved.committedCents),
    ],
    ["Opening funds", saved.openingCents],
    ["Published inflow", saved.inflowCents],
    ["Spent", savedSpent],
    ["Semestral Budget", saved.committedCents],
  ] as const;
  const hasLocalEdits = (Object.keys(draft) as (keyof typeof draft)[]).some(
    (field) => draft[field] !== savedDraft[field],
  );
  // A route refresh may deliver another officer's edit. Never attach its
  // version to a local draft, or replace a just-saved result with old props.
  const freshVersion = funds.updatedAt !== seenVersion;
  const staleDraft = freshVersion && funds.updatedAt !== saved.updatedAt && hasLocalEdits;
  if (freshVersion && !pending && !staleDraft) {
    setSeenVersion(funds.updatedAt);
    if (funds.updatedAt !== saved.updatedAt) {
      setSaved(funds);
      setDraft(draftFrom(funds));
      setSuccess(false);
      setError(null);
    }
  }
  const reload = staleDraft || error?.code === "conflict" || error?.code === "upstream_error";

  function requestReload() {
    if (hasLocalEdits) {
      setConfirmReload(true);
      return;
    }
    window.location.reload();
  }

  function update(field: keyof ReturnType<typeof draftFrom>, value: string) {
    setDraft((current) => (current ? { ...current, [field]: value } : current));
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
          setSaved(result.data);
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
      {open ? null : (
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
            <input type="hidden" name="termId" value={saved.termId} />
            <input type="hidden" name="updatedAt" value={saved.updatedAt} />
            <fieldset className="fin-public-funds__fields" disabled={pending}>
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
                  Published expenses <strong>{formatMoney(funds.publishedSpentCents)}</strong>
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
            {staleDraft ? (
              <p role="alert">
                Public funds changed while you were editing. Your edits are kept. Reload Finances to
                review the latest amounts.
              </p>
            ) : error ? (
              <p role="alert">{error.message}</p>
            ) : null}
            {success ? <p role="status">Public funds saved.</p> : null}
            <div className="fin-public-funds__actions">
              <Button type="submit" variant="primary" disabled={pending || negative || reload}>
                {pending ? "Saving…" : "Save public funds"}
              </Button>
              {reload ? (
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
