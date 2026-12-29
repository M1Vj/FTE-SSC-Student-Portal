"use client";

import { useEffect, useRef, useState } from "react";
import {
  clearDraft,
  isPublicConfirmation,
  postWithProgress,
  type PaymentDraft,
} from "./form-helpers";
import type { PublicPaymentResult } from "./payment-form";

export function usePaymentRecovery(
  slug: string,
  payableId: string,
  draft: PaymentDraft | null,
  lookupSaved = true,
) {
  const [busy, setBusyState] = useState(false);
  // A second click may arrive before React renders the disabled button.
  const sending = useRef(false);
  const [result, setResult] = useState<{
    submission: PublicPaymentResult;
    recovered: boolean;
    attempt: PaymentDraft;
  } | null>(null);
  const [failedKey, setFailedKey] = useState("");

  function setBusy(value: boolean) {
    sending.current = value;
    setBusyState(value);
  }

  // Only a mounted confirmation can retire its attempt. A response delivered
  // after navigation must leave the original lookup available on return.
  useEffect(() => {
    if (result?.attempt.payableId === payableId) clearDraft(slug, result.attempt);
  }, [result, slug, payableId]);

  // The submit route checks for a previous record before requiring a version
  // and proof. Omit both so a missed lookup cannot create another submission.
  async function recoverCode() {
    if (sending.current || !draft?.clientKey || draft.payableId !== payableId) return;
    setBusy(true);
    setFailedKey("");
    try {
      const body = new FormData();
      body.set(
        "details",
        JSON.stringify({
          payableId,
          clientKey: draft.clientKey,
          identity: { studentId: draft.fields["identity-studentId"] },
          transactionReference: draft.fields.transactionReference,
        }),
      );
      const { status, payload } = await postWithProgress("/api/pay/submit", body, () => {});
      if (
        status !== 200 ||
        payload.recovered !== true ||
        !isPublicConfirmation(payload.submission) ||
        (draft.totalCents != null &&
          (payload.submission.totalCents !== draft.totalCents ||
            (payload.submission.paymentPlan ?? "full") !== draft.paymentPlan ||
            (draft.paymentPlan === "half" &&
              payload.submission.fullTotalCents !== draft.fullTotalCents)))
      ) {
        setFailedKey(draft.clientKey);
        return;
      }
      setResult({
        submission: payload.submission as PublicPaymentResult,
        recovered: true,
        attempt: draft,
      });
    } catch {
      setFailedKey(draft.clientKey);
    } finally {
      setBusy(false);
    }
  }
  const recoveryOption =
    draft?.clientKey && draft.payableId === payableId ? (
      <>
        {!lookupSaved && (
          <p role="alert">
            We couldn’t save this update in your tab. Check for your PAY code before leaving and
            keep your proof.
          </p>
        )}
        <button
          type="button"
          className="pay-button pay-button--secondary"
          disabled={busy}
          onClick={recoverCode}
        >
          Check for my original PAY code
        </button>
        {failedKey === draft.clientKey && (
          <p role="alert">
            We couldn’t confirm your earlier submission. Keep your proof and contact the council
            before paying again.
          </p>
        )}
      </>
    ) : null;

  return { busy, setBusy, isSending: () => sending.current, result, setResult, recoveryOption };
}
