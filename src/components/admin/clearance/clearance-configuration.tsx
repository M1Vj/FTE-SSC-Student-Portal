"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ConfigurationSourceField } from "./configuration-source-field";
import type { ClearancePaymentPolicy } from "../../../domain/clearance-payment-policy";
import {
  configurationSourceErrors,
  type ClearanceSourceCatalog,
} from "../../../domain/clearance-source-catalog";
import {
  configurationErrors,
  projectConfigurationEnvelope,
  newClearanceConfiguration,
  reviewConfiguration,
  type ClearanceConfigurationDraft,
} from "@/domain/clearance-configuration";

/** Draft editor. Persistence is supplied by the authenticated setup host; local
 * planning alone never approves policy or changes student records. */
export function ClearanceConfiguration({
  initialDraft,
  onSaveDraft,
  onDirtyChange,
  disabled = false,
  sourceCatalog,
  paymentPolicy,
  headingLevel = 2,
}: {
  initialDraft?: ClearanceConfigurationDraft;
  sourceCatalog?: ClearanceSourceCatalog;
  paymentPolicy?: ClearancePaymentPolicy;
  onSaveDraft?: (draft: ClearanceConfigurationDraft) => Promise<void>;
  disabled?: boolean;
  onDirtyChange?: () => void;
  headingLevel?: 2 | 3;
} = {}) {
  const id = useId();
  const saveHintId = `${id}-save-hint`;
  const requirementsLegendRef = useRef<HTMLLegendElement>(null);
  const pendingRequirementsFocusRef = useRef(false);
  const TitleTag = headingLevel === 3 ? "h3" : "h2";
  const SubHeadingTag = headingLevel === 3 ? "h4" : "h3";
  const [draft, setDraft] = useState(() =>
    initialDraft ? structuredClone(initialDraft) : newClearanceConfiguration(),
  );
  const [review, setReview] = useState<ReturnType<typeof reviewConfiguration> | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [projection, setProjection] = useState("");
  const [projectionError, setProjectionError] = useState("");
  useEffect(() => {
    if (!pendingRequirementsFocusRef.current) return;
    pendingRequirementsFocusRef.current = false;
    requirementsLegendRef.current?.focus();
  }, [draft.requirements.length]);
  const errors = [
    ...configurationErrors(draft),
    ...(sourceCatalog ? configurationSourceErrors(draft, sourceCatalog) : []),
    ...(paymentPolicy?.mode === "all_payables" &&
    (!paymentPolicy.coverageComplete ||
      !paymentPolicy.approvalSupported ||
      draft.requirements.length !== sourceCatalog?.payments.length ||
      draft.requirements.some((r) => r.kind !== "payment" || r.manualVerification))
      ? ["Review every applicable payable and resolve coverage before saving this policy."]
      : []),
  ];
  function update(next: ClearanceConfigurationDraft) {
    setDraft(next);
    onDirtyChange?.();
    setProjection("");
    setProjectionError("");
    setReview(null);
    setShowErrors(false);
  }
  return (
    <section aria-labelledby={`${id}-title`}>
      <fieldset className="clearance-operator-setup__grid" disabled={disabled}>
        <legend>Template policy fields</legend>
        <TitleTag id={`${id}-title`}>Clearance template draft</TitleTag>
        <p className="clearance-operator-setup__hint">
          {onSaveDraft
            ? "Save a draft here, then approve and activate it below."
            : "This draft is lost when you leave or reload."}
        </p>
        <label className="admin-ui-field">
          Template ID{" "}
          <input
            value={draft.templateId ?? ""}
            onChange={(e) => update({ ...draft, templateId: e.target.value })}
          />
        </label>
        <label className="admin-ui-field">
          Template revision{" "}
          <input
            type="number"
            min="1"
            step="1"
            value={draft.revision ?? ""}
            onChange={(e) =>
              update({
                ...draft,
                revision: e.target.value === "" ? undefined : Number(e.target.value),
              })
            }
          />
        </label>
        <label className="admin-ui-field">
          Exact term ID{" "}
          <input
            value={draft.termId ?? ""}
            onChange={(e) => update({ ...draft, termId: e.target.value })}
          />
        </label>
        <label className="admin-ui-field">
          Approved term{" "}
          <input
            value={draft.term}
            maxLength={200}
            onChange={(e) => update({ ...draft, term: e.target.value })}
          />
        </label>
        <label className="admin-ui-field">
          Applicable groups (one per line)
          <textarea
            value={draft.applicableGroups.join("\n")}
            onChange={(e) => update({ ...draft, applicableGroups: e.target.value.split("\n") })}
          />
        </label>
        <fieldset>
          <legend ref={requirementsLegendRef} tabIndex={-1}>
            Approved requirements
          </legend>
          {paymentPolicy?.mode === "all_payables" && (
            <section aria-label="All-payables policy coverage">
              <SubHeadingTag>All applicable payables must be paid</SubHeadingTag>
              {paymentPolicy.activeApprovalCurrent === false && (
                <p role="alert">
                  Review changed payables and approve a new template revision. The previous policy
                  cannot be used for clearance decisions.
                </p>
              )}
              <p>
                {paymentPolicy.coverageComplete
                  ? `${paymentPolicy.sourceCount} applicable payables identified.`
                  : `${paymentPolicy.blockerCount} payable coverage issues must be resolved in Payments.`}
              </p>
              {!paymentPolicy.approvalSupported && (
                <p role="alert">
                  {paymentPolicy.coverageComplete && paymentPolicy.sourceCount === 0
                    ? "The term has no applicable payables. Empty clearance policies are not supported; no fee or requirement has been invented."
                    : "Policy approval is blocked. Classify unmapped payables and correct unsupported source settings before reviewing a new template revision."}
                </p>
              )}
              {paymentPolicy.blockers.length > 0 && (
                <ul>
                  {paymentPolicy.blockers.map((b, i) => (
                    <li key={b.payableId ?? i}>
                      {b.payableId ?? "Catalog"}: {b.reason.replaceAll("_", " ")}
                    </li>
                  ))}
                </ul>
              )}
              <p>
                Payment satisfaction makes a student eligible for clearance. It never signs
                automatically.
              </p>
            </section>
          )}
          {sourceCatalog && (
            <>
              <p className="clearance-operator-setup__hint">
                Showing payables linked to this term. Manage payables under Payments.
              </p>
              <button
                className="admin-ui-button admin-ui-button--secondary"
                type="button"
                disabled={
                  sourceCatalog.payments.length === 0 ||
                  (paymentPolicy?.mode === "all_payables" && !paymentPolicy.approvalSupported)
                }
                onClick={() =>
                  update({
                    ...draft,
                    requirements: sourceCatalog.payments.map((source) => ({
                      id: `payable-${source.id}`,
                      label: source.label,
                      kind: "payment",
                      sourceId: source.id,
                      chargeCents: String(source.chargeCents),
                      manualVerification: false,
                      verificationGuidance: "",
                    })),
                  })
                }
              >
                Use all {sourceCatalog.payments.length} listed term payables
              </button>
              <p>
                This replaces the requirements in this draft. Review every payable before saving.
              </p>
            </>
          )}
          {draft.requirements.map((r, index) => (
            <fieldset className="clearance-operator-setup__grid" key={index}>
              <legend>Requirement {index + 1}</legend>
              <label className="admin-ui-field">
                Requirement ID{" "}
                <input
                  value={r.id ?? ""}
                  onChange={(e) =>
                    update({
                      ...draft,
                      requirements: draft.requirements.map((item, i) =>
                        i === index ? { ...item, id: e.target.value } : item,
                      ),
                    })
                  }
                />
              </label>
              <ConfigurationSourceField
                requirement={r}
                catalog={sourceCatalog}
                onChange={(change) =>
                  update({
                    ...draft,
                    requirements: draft.requirements.map((item, i) =>
                      i === index ? { ...item, ...change } : item,
                    ),
                  })
                }
              />
              <label className="admin-ui-field">
                Name{" "}
                <input
                  maxLength={200}
                  value={r.label}
                  onChange={(e) =>
                    update({
                      ...draft,
                      requirements: draft.requirements.map((item, i) =>
                        i === index ? { ...item, label: e.target.value } : item,
                      ),
                    })
                  }
                />
              </label>
              <label className="admin-ui-field">
                Evidence type{" "}
                <select
                  value={r.kind}
                  disabled={paymentPolicy?.mode === "all_payables"}
                  onChange={(e) =>
                    update({
                      ...draft,
                      requirements: draft.requirements.map((item, i) =>
                        i === index && item.kind !== e.target.value
                          ? {
                              ...item,
                              kind: e.target.value as typeof r.kind,
                              sourceId: "",
                              chargeCents: undefined,
                            }
                          : item,
                      ),
                    })
                  }
                >
                  <option value="manual">Manual evidence</option>
                  <option value="payment">Payment</option>
                  <option value="attendance">Attendance</option>
                </select>
              </label>
              {paymentPolicy?.mode !== "all_payables" && (
                <>
                  <label className="admin-ui-field">
                    <input
                      type="checkbox"
                      checked={r.manualVerification}
                      onChange={(e) =>
                        update({
                          ...draft,
                          requirements: draft.requirements.map((item, i) =>
                            i === index ? { ...item, manualVerification: e.target.checked } : item,
                          ),
                        })
                      }
                    />
                    Allow authorized officers to verify off-system evidence
                  </label>
                  <label className="admin-ui-field">
                    Approved verification evidence/guidance{" "}
                    <input
                      maxLength={200}
                      value={r.verificationGuidance}
                      onChange={(e) =>
                        update({
                          ...draft,
                          requirements: draft.requirements.map((item, i) =>
                            i === index ? { ...item, verificationGuidance: e.target.value } : item,
                          ),
                        })
                      }
                    />
                  </label>
                </>
              )}
              <button
                className="admin-ui-button admin-ui-button--secondary"
                type="button"
                onClick={() => {
                  pendingRequirementsFocusRef.current = true;
                  update({
                    ...draft,
                    requirements: draft.requirements.filter((_, i) => i !== index),
                  });
                }}
              >
                Remove requirement {index + 1}
              </button>
            </fieldset>
          ))}
          {paymentPolicy?.mode !== "all_payables" && (
            <button
              className="admin-ui-button admin-ui-button--secondary"
              type="button"
              disabled={draft.requirements.length >= 50}
              onClick={() =>
                update({
                  ...draft,
                  requirements: [
                    ...draft.requirements,
                    {
                      label: "",
                      kind: "manual",
                      manualVerification: false,
                      verificationGuidance: "",
                    },
                  ],
                })
              }
            >
              Add requirement
            </button>
          )}
        </fieldset>
        {paymentPolicy?.mode !== "all_payables" && (
          <p className="clearance-operator-setup__hint">
            Missing records remain unknown. Manual verification requires an authorized officer,
            evidence and a reason.
          </p>
        )}
        <button
          className="admin-ui-button admin-ui-button--secondary"
          type="button"
          onClick={() => {
            setShowErrors(true);
            if (!errors.length) setReview(reviewConfiguration(draft));
          }}
        >
          Review planning labels
        </button>
        {showErrors && errors.length > 0 && (
          <div role="alert">
            <p>Resolve these items before review:</p>
            <ul>
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </div>
        )}
        {review && (
          <section aria-label="Draft review">
            <SubHeadingTag>Reviewed local draft, not published</SubHeadingTag>
            <p>Term: {review.configuration.term}</p>
            <p>Groups: {review.configuration.applicableGroups.join(", ")}</p>
            <ul>
              {review.configuration.requirements.map((r) => (
                <li key={r.label}>
                  {r.label}: {r.kind}; off-system verification{" "}
                  {r.manualVerification ? "proposed" : "not proposed"}. Evidence guidance:{" "}
                  {r.verificationGuidance || "Not configured"}
                </li>
              ))}
            </ul>
          </section>
        )}
        {!onSaveDraft && (
          <button
            className="admin-ui-button admin-ui-button--secondary"
            type="button"
            onClick={() => {
              try {
                setProjection(JSON.stringify(projectConfigurationEnvelope(draft), null, 2));
                setProjectionError("");
              } catch (error) {
                setProjection("");
                setProjectionError(
                  error instanceof Error ? error.message : "Review configuration.",
                );
              }
            }}
          >
            Prepare draft source mapping
          </button>
        )}
        {projectionError && <p role="alert">{projectionError}</p>}
        {projection && (
          <label className="admin-ui-field">
            Validated local draft template, source plan and planning proposals (not saved or
            approved)
            <textarea readOnly value={projection} rows={14} />
          </label>
        )}
        {onSaveDraft && (
          <>
            <button
              className="admin-ui-button admin-ui-button--secondary"
              type="button"
              disabled={errors.length > 0}
              aria-describedby={errors.length > 0 ? saveHintId : undefined}
              onClick={async () => {
                try {
                  if (errors.length) throw Error("Review the current source mapping.");
                  projectConfigurationEnvelope(draft);
                } catch (error) {
                  setProjectionError(
                    error instanceof Error ? error.message : "Review the current source mapping.",
                  );
                  return;
                }
                try {
                  await onSaveDraft(structuredClone(draft));
                  setProjectionError("");
                } catch {
                  // Host renders the authoritative role="alert" banner on save failure.
                }
              }}
            >
              Save reviewed draft
            </button>
            {errors.length > 0 && (
              <p id={saveHintId} className="clearance-operator-setup__hint">
                Fix the issues above before saving this draft.
              </p>
            )}
          </>
        )}
        {!onSaveDraft && (
          <>
            <button
              className="admin-ui-button admin-ui-button--secondary"
              type="button"
              disabled
              aria-describedby={`${id}-publish`}
            >
              Publish template (unavailable)
            </button>
            <p id={`${id}-publish`} className="clearance-operator-setup__hint">
              Publishing is available only from the connected Clearance setup page.
            </p>
          </>
        )}
      </fieldset>
    </section>
  );
}
