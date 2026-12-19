"use client";

import type { ReactNode } from "react";
import "../../../styles/public-privacy.css";

export type PrivacyField = { label: string; value: string | null | undefined };

type PrivacyDisclosureProps = {
  summary: string;
  fields: PrivacyField[];
  describedById: string;
  label?: string;
  consentLabel?: string;
  consentId?: string;
  checked?: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  invalid?: boolean;
  errorId?: string;
  children?: ReactNode;
};

export function PrivacyDisclosure({
  summary,
  fields,
  describedById,
  label,
  consentLabel = "I agree to the privacy notice above.",
  consentId,
  checked,
  onChange,
  disabled,
  invalid,
  errorId,
  children,
}: PrivacyDisclosureProps) {
  const provided = fields.flatMap(({ label, value }) =>
    value?.trim() ? [{ label, value: value.trim() }] : [],
  );
  if (!provided.length && !children) return null;
  const Root = label ? "section" : "div";
  return (
    <Root className="public-privacy" aria-label={label}>
      <div id={describedById}>
        <p className="public-privacy__summary">{summary}</p>
        <details className="public-privacy__details">
          <summary>
            Read the full privacy notice
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="2" />
            </svg>
          </summary>
          {provided.length > 0 && (
            <dl>
              {provided.map(({ label, value }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {children}
        </details>
      </div>
      {consentId && (
        <label className="public-privacy__consent" htmlFor={consentId}>
          <input
            type="checkbox"
            id={consentId}
            name="consent"
            required
            checked={checked}
            disabled={disabled}
            aria-invalid={invalid || undefined}
            aria-describedby={errorId ? `${describedById} ${errorId}` : describedById}
            onChange={(event) => onChange?.(event.currentTarget.checked)}
          />
          <span>{consentLabel}</span>
        </label>
      )}
    </Root>
  );
}
