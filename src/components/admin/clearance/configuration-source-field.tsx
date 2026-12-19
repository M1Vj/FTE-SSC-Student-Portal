"use client";
import type { ClearanceConfigurationDraft } from "../../../domain/clearance-configuration";
import type { ClearanceSourceCatalog } from "../../../domain/clearance-source-catalog";
type Requirement = ClearanceConfigurationDraft["requirements"][number];

export function ConfigurationSourceField({
  requirement: r,
  catalog,
  onChange,
}: {
  requirement: Requirement;
  catalog?: ClearanceSourceCatalog;
  onChange(change: Partial<Requirement>): void;
}) {
  if (r.kind === "manual" || !catalog)
    return (
      <>
        <label className="admin-ui-field">
          {r.kind === "manual" ? "Manual checklist ID" : "Exact source ID"}
          <input
            value={r.sourceId ?? ""}
            onChange={(e) => onChange({ sourceId: e.target.value })}
          />
        </label>
        {r.kind === "payment" && (
          <label className="admin-ui-field">
            Approved charge (integer cents, explicit zero allowed)
            <input
              inputMode="numeric"
              value={r.chargeCents ?? ""}
              onChange={(e) => onChange({ chargeCents: e.target.value })}
            />
          </label>
        )}
      </>
    );
  const rows = r.kind === "payment" ? catalog.payments : catalog.attendance;
  const selected = rows.find((source) => source.id === r.sourceId);
  const payment =
    r.kind === "payment" ? catalog.payments.find((source) => source.id === r.sourceId) : undefined;
  return (
    <>
      <label className="admin-ui-field">
        {r.kind === "payment" ? "Payment source" : "Attendance source"}
        <select
          value={r.sourceId ?? ""}
          onChange={(e) => {
            const source = rows.find((value) => value.id === e.target.value);
            const charge =
              r.kind === "payment"
                ? catalog.payments.find((value) => value.id === source?.id)?.chargeCents
                : undefined;
            onChange({
              sourceId: source?.id ?? "",
              chargeCents: charge === undefined ? undefined : String(charge),
            });
          }}
        >
          <option value="">Choose a source for this term</option>
          {r.sourceId && !selected && (
            <option value={r.sourceId}>Unavailable saved source · {r.sourceId}</option>
          )}
          {rows.map((source) => (
            <option key={source.id} value={source.id}>
              {source.label}
            </option>
          ))}
        </select>
      </label>
      {!rows.length && (
        <p>
          No {r.kind === "payment" ? "payment" : "attendance"} sources are mapped to this term.
          Check the source setup before selecting one.
        </p>
      )}
      {r.sourceId && !selected && (
        <p role="alert">
          This saved source is unavailable for this term. Select a reviewed replacement before
          saving or approving.
        </p>
      )}
      {payment && (
        <>
          <label className="admin-ui-field">
            Selected charge (integer cents)
            <input readOnly value={r.chargeCents ?? ""} />
          </label>
          {r.chargeCents !== String(payment.chargeCents) && (
            <p role="alert">
              The catalog charge changed. Select this source again only after reviewing its current
              charge of {payment.chargeCents} cents.
            </p>
          )}
        </>
      )}
      {selected && (
        <details>
          <summary>Source details</summary>
          <p>
            {selected.id} ·{" "}
            {"version" in selected
              ? `Version ${selected.version}`
              : `Revision ${selected.revision}`}
          </p>
        </details>
      )}
      <p>
        Selecting a source copies its current mapping into this draft. It does not approve policy or
        verify any student.
      </p>
    </>
  );
}
