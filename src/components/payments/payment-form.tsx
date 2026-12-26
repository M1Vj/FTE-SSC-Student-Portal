"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  IDENTITY_FIELDS,
  halfPaymentCents,
  isOpen,
  money,
  pesosToCents,
  paymentPrivacyNotice,
  privacySummary,
  MAX_PROOF_BYTES,
  type Payable,
  type PaymentMethod,
  type PaymentPlan,
  type publicSubmission,
} from "@/domain/payments";
import { MAX_COMPRESSED_IMAGE_BYTES, isCompressibleImageFile } from "@/lib/images/compress-image";
import { MAX_RAW_UPLOAD_BYTES, compressUploadFile } from "@/lib/files/compress-upload";
import {
  STUDENT_DETAIL_PLACEHOLDER_EXAMPLES,
  validateStudentDetailAgainstPlaceholder,
  type StudentDetailPlaceholders,
} from "@/domain/student-detail-placeholders";
import { PrivacyDisclosure } from "@/components/public/privacy-disclosure";
import {
  paymentAction,
  UnconfirmedPayment,
  type CashObserver,
} from "@/components/admin/payments/api";
import { installmentGuidance, installmentLabel, installmentPreview } from "./installment";
import { usePaymentRecovery } from "./payment-recovery";
import { PaymentErrorNotice } from "./payment-error";
import { PayTo, paymentReferenceLabel } from "./pay-to";
import {
  MAX_CART_LINES,
  PAYMENT_CONNECTION_ERROR,
  PAYMENT_RETRY_GUIDANCE,
  PAYMENT_UPLOAD_TIMEOUT,
  UploadNetworkError,
  addCartItem,
  cartItemLabel,
  cartSubtotalCents,
  cartTotalQuantity,
  clearDraft,
  isPublicConfirmation,
  copyText,
  formFields,
  formatBytes,
  maxAddableForVariant,
  orderLimit,
  receiverKey,
  postWithProgress,
  readDraft,
  rememberReference,
  removeCartItem,
  restoreCartFromDraft,
  restoredMethodId,
  sameAttempt,
  stepCartItemQuantity,
  validateCart,
  variantRemainingStock,
  writeDraft,
  type PaymentCartItem,
  type PaymentDraft,
} from "./form-helpers";

export type PublicPaymentResult = ReturnType<typeof publicSubmission> & {
  receiptEmail?: string | null;
};

export function PaymentSteps({
  status,
  goods,
  fulfilment = null,
}: {
  status: string;
  goods: boolean;
  fulfilment?: string | null;
}) {
  if (status !== "Pending verification" && status !== "Verified") return null;
  const steps = ["Submitted", "Officer checks your payment", "Verified"];
  if (goods) steps.push("Ready to claim");
  const released = fulfilment === "Ready to claim" || fulfilment === "Claimed";
  const done = status === "Verified" ? (released ? steps.length : 3) : 1;
  const current = status === "Pending verification" ? 1 : -1;
  return (
    <ol className="pay-steps" aria-label="Payment progress">
      {steps.map((step, index) => (
        <li
          key={step}
          className={index < done ? "is-done" : index === current ? "is-current" : undefined}
          aria-current={index === current ? "step" : undefined}
        >
          {step}
          {index < done ? <span aria-hidden="true"> ✓</span> : null}
          {index < done ? <span className="pay-sr-only"> (done)</span> : null}
          {index === current ? " (now)" : null}
        </li>
      ))}
    </ol>
  );
}

export function verifyPromise(days: number | null | undefined) {
  if (!days) return null;
  return `Officers usually check payments within ${days} ${days === 1 ? "day" : "days"}.`;
}

export const paymentOutcomeGuidance: Record<string, string> = {
  Verified: "An officer has confirmed this payment. That does not confirm clearance.",
  Rejected:
    "Contact the council for correction instructions. Give your council PAY code and keep your transaction proof. Check with an officer before sending another payment or submission.",
  Cancelled:
    "The council has cancelled this record. This status does not confirm a refund. Contact the council if you already paid.",
  Refunded:
    "An officer has recorded a refund. This page does not send money. Check your receiving account or confirm the cash return with the council.",
};

export function PaymentResult({
  submission,
  recovered = false,
  goods = false,
}: {
  submission: PublicPaymentResult;
  recovered?: boolean;
  goods?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [copyNotice, setCopyNotice] = useState("");
  useEffect(() => heading.current?.focus(), []);
  const promise = verifyPromise(submission.verifyWithinDays);
  const installment = installmentGuidance(submission);
  const pending = submission.paymentStatus === "Pending verification";
  return (
    <section className="pay-panel pay-result" aria-label="Payment submission">
      <p className="pay-eyebrow">{submission.paymentStatus}</p>
      <h2 tabIndex={-1} ref={heading}>
        Save your council PAY code
      </h2>
      {recovered && <p role="status">This payment was already submitted. Here is your PAY code.</p>}
      <output aria-label="Reference code" className="pay-reference">
        {submission.reference}
      </output>
      <p>
        {submission.payableTitle} · {money(submission.totalCents)}
        {submission.paymentPlan === "half" ? ` · ${installmentLabel(submission)}` : ""}
      </p>
      {pending ? (
        <p>
          We received your submission. An officer will check it against the council&apos;s payment
          records. <strong>Don&apos;t send this payment again while you wait.</strong>
          {promise ? ` ${promise}` : ""}
        </p>
      ) : (
        <p>{paymentOutcomeGuidance[submission.paymentStatus]}</p>
      )}
      {installment && <p>{installment}</p>}
      {pending && submission.receiptEmail && (
        <p>
          We&apos;ll email your receipt to {submission.receiptEmail} after an officer verifies your
          payment. Check your spam folder if it doesn&apos;t arrive.
        </p>
      )}
      <PaymentSteps
        status={submission.paymentStatus}
        goods={goods}
        fulfilment={submission.fulfilmentStatus}
      />
      <p>
        Save this code or take a private screenshot. You&apos;ll need it with your student ID to
        check your status. Keep it private.
      </p>
      <div className="pay-actions">
        <button
          className="pay-button"
          type="button"
          onClick={async () => {
            setCopyNotice(
              (await copyText(submission.reference))
                ? "Reference copied. Paste it on the status page and enter your student ID."
                : "Select and copy the PAY code above, or take a private screenshot before opening the status page.",
            );
          }}
        >
          Copy reference code
        </button>
        <Link
          className="pay-button pay-button--secondary"
          href="/pay/status"
          onClick={() => rememberReference(submission.reference)}
        >
          Check payment status
        </Link>
      </div>
      {copyNotice && <p role="status">{copyNotice}</p>}
    </section>
  );
}

function transactionReferencePlaceholder(kind: PaymentMethod["kind"] | undefined, cash: boolean) {
  if (cash || kind === "cash") return "OR-2026-001";
  if (kind === "gcash") return "1234 567 890123";
  if (kind === "maya") return "Maya reference ID";
  if (kind === "bank") return "Bank reference number";
  return "Reference number";
}

function proofPrecheckError(file: File | null | undefined) {
  if (!file || !file.size) return "";
  const mime = file.type.trim().toLowerCase();
  const isPdf =
    mime === "application/pdf" ||
    ((!mime || mime === "application/octet-stream") && /\.pdf$/i.test(file.name.trim()));
  if (!isPdf && !isCompressibleImageFile(file)) {
    return "Choose an image or PDF receipt (SVG files are not allowed).";
  }
  if (file.size > MAX_RAW_UPLOAD_BYTES) {
    return "This file is over 25 MB. Choose a smaller screenshot or PDF.";
  }
  return "";
}

export function ClosedPaymentRecovery({
  slug,
  payableId,
  goods,
}: {
  slug: string;
  payableId: string;
  goods: boolean;
}) {
  const [draft, setDraft] = useState<PaymentDraft | null>(null);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setDraft(readDraft(slug, payableId));
    });
    return () => {
      cancelled = true;
    };
  }, [slug, payableId]);
  const { result, recoveryOption } = usePaymentRecovery(slug, payableId, draft);
  return result ? (
    <PaymentResult submission={result.submission} recovered goods={goods} />
  ) : (
    recoveryOption
  );
}

// A same-document navigation does not fire a storage event. Notify mounted
// forms as well as updating the saved attempt for subsequent visits.
const receiverConflicts = new Set<(slug: string, attempt: PaymentDraft, saved: boolean) => void>();

type PaymentFormProps = {
  payable: Payable;
  cash?: boolean;
  onSaved?: (submission: PublicPaymentResult) => void;
  onCashRequest?: CashObserver;
  stock?: Record<string, number>;
  studentPlaceholders?: Partial<StudentDetailPlaceholders>;
};

export function PaymentForm(props: PaymentFormProps) {
  return (
    <PaymentEntry
      key={JSON.stringify([props.payable.id, props.payable.slug, !!props.cash])}
      {...props}
    />
  );
}

function PaymentEntry({
  payable: p,
  cash = false,
  onSaved,
  onCashRequest,
  stock,
  studentPlaceholders,
}: PaymentFormProps) {
  const methods = p.methods.filter((m) => (cash ? m.kind === "cash" : m.kind !== "cash"));
  const [receiver, setReceiver] = useState({
    version: p.version,
    id: methods[0]?.id ?? "",
    key: receiverKey(methods[0]),
  });
  const methodId =
    cash ||
    (receiver.version === p.version &&
      receiver.key === receiverKey(methods.find((m) => m.id === receiver.id)))
      ? receiver.id
      : "";
  function setMethodId(id: string) {
    setReceiver({ version: p.version, id, key: receiverKey(methods.find((m) => m.id === id)) });
    setConsent(false);
    setProofError("");
    setShrinkNotice("");
  }
  const [draftChecked, setDraftChecked] = useState(cash);
  const [closed, setClosed] = useState(false);
  const [options, setOptions] = useState(p.optionGroups.map((g) => g.values[0]));
  const limit = orderLimit(p);
  const showQuantity = p.maxQuantity > 1;
  const [quantityText, setQuantity] = useState("1");
  const quantity = showQuantity ? Number(quantityText) : 1;
  const [quantityEdited, setQuantityEdited] = useState(false);
  const [stockRejection, setStockRejection] = useState("");
  const [cart, setCart] = useState<PaymentCartItem[]>([]);
  const [cartFeedback, setCartFeedback] = useState("");
  const [cartTouched, setCartTouched] = useState(false);
  const [contribution, setContribution] = useState((p.minimumCents / 100).toFixed(2));
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>("full");
  const [error, setError] = useState("");
  const [cashLocked, setCashLocked] = useState(false);
  const [amountErrors, setAmountErrors] = useState({ contribution: "", paid: "" });
  const [emailError, setEmailError] = useState("");
  const emailInput = useRef<HTMLInputElement>(null);
  const [proofError, setProofError] = useState("");
  const [consent, setConsent] = useState(false);
  const [fieldError, setFieldError] = useState<{ id: string; message: string } | null>(null);
  const [upload, setUpload] = useState<number | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [shrinkNotice, setShrinkNotice] = useState("");
  const [draft, setDraft] = useState<PaymentDraft | null>(null);
  // Track the last saved text separately from edits that did not fit. Once
  // submitted, the client key identifies the attempt even in private mode.
  const ownedDraft = useRef<PaymentDraft | null>(null);
  const draftDirty = useRef(false);
  const [lookupSaved, setLookupSaved] = useState(true);
  const attempt = draft?.clientKey ? draft : null;
  const { busy, setBusy, isSending, result, setResult, recoveryOption } = usePaymentRecovery(
    p.slug,
    p.id,
    draft,
    lookupSaved,
  );
  const [formKey, setFormKey] = useState(0);
  const [restored, setRestored] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const pendingSave = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(
    null,
  );
  const contributionInput = useRef<HTMLInputElement>(null),
    paidInput = useRef<HTMLInputElement>(null);
  const privacy = paymentPrivacyNotice(p, cash);
  const selected = p.variants.find(
    (v) => v.options.every((o, i) => o === options[i]) && v.options.length === options.length,
  );
  const method = methods.find((m) => m.id === methodId);
  const cartEnabled =
    !cash && p.pricing === "variants" && p.variants.length > 1 && p.maxQuantity > 1;
  // Before the first add the picker is a single-item order. Removing the final
  // line must leave an empty order, even when the draft is restored.
  const cartActive = cartEnabled && cartTouched;
  const emptyOrder = cartActive && cart.length === 0;
  const cartTotalQty = cartActive ? cartTotalQuantity(cart) : 0;
  const cartValidationError = emptyOrder
    ? "Your order is empty. Add an item before paying."
    : cartActive
      ? stockRejection || validateCart(p, cart, stock)
      : "";
  const remaining =
    p.pricing === "variants" && selected ? (stock?.[selected.id] ?? selected.stock) : null;
  const selectionUnavailable = p.pricing === "variants" && (!selected || remaining === 0);
  const maxQuantity = Math.min(limit, remaining ?? limit);
  const pickerMaxAddable =
    cartEnabled && selected ? maxAddableForVariant(p, cart, selected.id, stock) : 0;
  const pickerQuantityValid = Number.isInteger(quantity) && quantity >= 1;
  const canAddToOrder =
    cartEnabled &&
    !!selected &&
    !selectionUnavailable &&
    pickerQuantityValid &&
    quantity <= pickerMaxAddable &&
    (cart.some((item) => item.variantId === selected.id) || cart.length < MAX_CART_LINES);
  const addToOrderHint = !cartEnabled
    ? ""
    : cartTotalQty >= limit
      ? `Max ${limit} items per order reached.`
      : selectionUnavailable
        ? cartActive
          ? "This option is sold out."
          : ""
        : !pickerQuantityValid
          ? cartActive
            ? "Enter a whole quantity of at least 1."
            : ""
          : selected &&
              !cart.some((item) => item.variantId === selected.id) &&
              cart.length >= MAX_CART_LINES
            ? `You can include up to ${MAX_CART_LINES} different options per order.`
            : pickerMaxAddable === 0 && remaining !== null
              ? `All ${remaining} left for this option are in your order.`
              : quantity > pickerMaxAddable && cartActive
                ? remaining !== null &&
                  remaining -
                    (cart.find((item) => item.variantId === selected?.id)?.quantity ?? 0) <
                    limit - cartTotalQty
                  ? `Only ${pickerMaxAddable} more left for this option.`
                  : `You can add up to ${pickerMaxAddable} more (max ${limit} items per order).`
                : "";
  const quantityError = cartActive
    ? ""
    : stockRejection ||
      (selectionUnavailable
        ? "This combination is unavailable or sold out. Choose an available combination before paying."
        : quantity > maxQuantity
          ? remaining !== null && remaining < limit
            ? `Only ${remaining} left. Choose a smaller quantity before paying.`
            : `You can order up to ${maxQuantity} at a time.`
          : !pickerQuantityValid
            ? "Enter a whole quantity of at least 1."
            : "");
  let unitCents = p.priceCents;
  let contributionValid = p.pricing !== "contribution";
  if (p.pricing === "variants") unitCents = selected?.priceCents ?? 0;
  if (p.pricing === "contribution") {
    if (cash) {
      try {
        unitCents = pesosToCents(contribution);
        contributionValid = unitCents >= p.minimumCents;
      } catch {
        unitCents = 0;
      }
    } else {
      unitCents = p.minimumCents;
      contributionValid = true;
    }
  }
  const effectivePlan: PaymentPlan = p.allowHalfPayment === true ? paymentPlan : "full";
  const fullDueCents = cartActive ? cartSubtotalCents(cart) : unitCents * quantity;
  const halfDueCents = halfPaymentCents(fullDueCents);
  const dueCents = effectivePlan === "half" ? halfDueCents : fullDueCents;
  // The server caps the full order even when only half is due today.
  const overLimit = fullDueCents > 100_000_000;
  const lines = cartActive
    ? cart.map(({ variantId, quantity: lineQty, unitCents: lineUnitCents }) => ({
        variantId,
        quantity: lineQty,
        unitCents: lineUnitCents,
      }))
    : [{ variantId: selected?.id ?? "base", quantity, unitCents }];
  const orderKey = JSON.stringify([lines, effectivePlan, dueCents]);
  const changedAttempt =
    !!attempt &&
    (!method ||
      restoredMethodId(p, attempt) !== methodId ||
      attempt.orderKey !== orderKey ||
      !attempt.fields["identity-studentId"]?.trim() ||
      !attempt.fields.transactionReference?.trim());
  const receiverStale = attempt?.receiverStale === true && attempt.payableVersion === p.version;
  const invalidContribution = !contributionValid;
  const paymentCorrection = invalidContribution
    ? `Minimum contribution is ${money(p.minimumCents)} per item. Enter a valid contribution before paying.`
    : overLimit
      ? "The full order exceeds the ₱1,000,000 limit. Reduce the quantity or amount before paying."
      : cartActive
        ? cartValidationError
        : quantityError;
  const hasSelectionBlocked = !invalidContribution && !!paymentCorrection;
  const amountDue = (dueCents / 100).toFixed(2);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function checkWindow() {
      clearTimeout(timer);
      const now = Date.now();
      const open = isOpen(p, now);
      setClosed(!open);
      const next = Date.parse(open ? p.closesAt : p.opensAt);
      if (next > now) timer = setTimeout(checkWindow, Math.min(next - now, 2_147_483_647));
    }
    checkWindow();
    window.addEventListener("pageshow", checkWindow);
    document.addEventListener("visibilitychange", checkWindow);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", checkWindow);
      document.removeEventListener("visibilitychange", checkWindow);
    };
  }, [p]);

  // Restore a draft kept from before an app switch (online payers only).
  useEffect(() => {
    if (cash) return;
    function withdraw(slug: string, rejected: PaymentDraft, saved: boolean) {
      const current = ownedDraft.current;
      if (slug !== p.slug || !current || !sameAttempt(current, rejected)) return;
      ownedDraft.current = { ...current, receiverStale: true };
      setDraft(ownedDraft.current);
      setLookupSaved(saved);
    }
    receiverConflicts.add(withdraw);
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const saved = readDraft(p.slug, p.id);
      ownedDraft.current = saved;
      setDraftChecked(true);
      if (!saved || saved.payableId !== p.id) return;
      if (saved.options?.length === p.optionGroups.length)
        setOptions(
          saved.options.map((value, i) =>
            p.optionGroups[i]?.values.includes(value) ? value : p.optionGroups[i]!.values[0]!,
          ),
        );
      if (saved.quantity != null && showQuantity) setQuantity(String(saved.quantity));
      const restoredCart = cartEnabled ? restoreCartFromDraft(p, saved.cart) : [];
      if (cartEnabled && Array.isArray(saved.cart)) {
        setCart(restoredCart);
        setCartTouched(true);
      }
      if (saved.contribution) setContribution(saved.contribution);
      if (
        p.allowHalfPayment === true &&
        (saved.paymentPlan === "full" || saved.paymentPlan === "half")
      )
        setPaymentPlan(saved.paymentPlan);
      const savedMethod = restoredMethodId(p, saved);
      setMethodId(savedMethod);
      setDraft(saved);
      setFormKey((k) => k + 1);
      setRestored(
        !savedMethod ||
          !!saved.clientKey ||
          Object.values(saved.fields).some((value) => value.trim() !== "") ||
          (saved.quantity ?? 1) > 1 ||
          Array.isArray(saved.cart) ||
          (p.allowHalfPayment === true && saved.paymentPlan === "half"),
      );
    });
    return () => {
      cancelled = true;
      receiverConflicts.delete(withdraw);
    };
    // Restore once per payable; methods derive from the same payable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cash, p.slug]);

  function cancelDraftSave() {
    if (pendingSave.current) clearTimeout(pendingSave.current.timer);
    pendingSave.current = null;
  }

  function persistDraft(form: HTMLFormElement) {
    const next: PaymentDraft = {
      v: 1,
      payableId: p.id,
      payableVersion: p.version,
      receiverKey: receiverKey(method),
      orderKey,
      options,
      quantity,
      ...(cartActive ? { cart } : {}),
      contribution,
      paymentPlan: effectivePlan,
      methodId,
      fields: formFields(form),
      totalCents: dueCents,
      fullTotalCents: fullDueCents,
    };
    if (writeDraft(p.slug, next, ownedDraft.current)) ownedDraft.current = next;
    setDraft(next);
    return next;
  }

  function saveDraftSoon() {
    if (cash || isSending() || attempt || !draftChecked) return;
    cancelDraftSave();
    const save = () => {
      cancelDraftSave();
      if (formRef.current) persistDraft(formRef.current);
    };
    pendingSave.current = { timer: setTimeout(save, 400), save };
  }
  useEffect(() => {
    // Persist the first controlled edit too. The initial async storage check
    // can finish after that edit, so waiting for an existing draft would lose
    // the first selection.
    if (!cash && draftChecked && draftDirty.current) saveDraftSoon();
    // A client-side navigation can unmount the form without a pagehide event.
    if (emptyOrder) pendingSave.current?.save();
    // Refresh pending saves after controlled choices update, including the first edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    options,
    quantity,
    contribution,
    paymentPlan,
    methodId,
    cart,
    cartTouched,
    emptyOrder,
    draftChecked,
  ]);
  useEffect(() => {
    if (cash) return;
    // A switch to the banking app may suspend the tab before the debounce expires.
    const flush = () => pendingSave.current?.save();
    const onVisibilityChange = () => {
      if (document.hidden) flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      cancelDraftSave();
    };
  }, [cash, p.slug]);

  function handleAddToCart() {
    if (!cartEnabled || !selected) return;
    draftDirty.current = true;
    const outcome = addCartItem(p, cart, selected.id, quantity, stock);
    if (!outcome.ok) {
      setCartFeedback(outcome.reason);
      return;
    }
    setCartTouched(true);
    setCart(outcome.cart);
    setQuantity("1");
    setQuantityEdited(true);
    setStockRejection("");
    setError("");
    setAmountErrors((old) => ({ ...old, paid: "" }));
    setCartFeedback(
      quantity > 1
        ? `Added ${outcome.label} (×${quantity}) to order.`
        : `Added ${outcome.label} to order.`,
    );
  }

  function handleStepCart(variantId: string, delta: number) {
    if (!cartEnabled) return;
    draftDirty.current = true;
    setCart((old) => stepCartItemQuantity(p, old, variantId, delta, stock));
    setQuantityEdited(true);
    setStockRejection("");
    setError("");
    setCartFeedback("");
    setAmountErrors((old) => ({ ...old, paid: "" }));
  }

  function handleRemoveCart(variantId: string) {
    if (!cartEnabled) return;
    draftDirty.current = true;
    const index = cart.findIndex((item) => item.variantId === variantId);
    const target = cart[index];
    setCart((old) => removeCartItem(old, variantId));
    setQuantityEdited(true);
    setStockRejection("");
    setError("");
    setAmountErrors((old) => ({ ...old, paid: "" }));
    setCartFeedback(target ? `Removed ${cartItemLabel(target.options)} from order.` : "");
    // The pressed button is gone, so hand focus to the next line or back to the picker.
    requestAnimationFrame(() => {
      const form = formRef.current;
      const remaining = form?.querySelectorAll<HTMLButtonElement>(".pay-cart-remove");
      const target =
        remaining?.[Math.min(index, remaining.length - 1)] ??
        form?.querySelector<HTMLButtonElement>(".pay-cart-add:enabled") ??
        form?.querySelector<HTMLSelectElement>(".pay-selection select");
      target?.focus({ preventScroll: true });
    });
  }

  function startOver() {
    if (isSending()) return;
    cancelDraftSave();
    draftDirty.current = false;
    if (ownedDraft.current) clearDraft(p.slug, ownedDraft.current);
    ownedDraft.current = null;
    setLookupSaved(true);
    setCartTouched(false);
    setDraft(null);
    setRestored(false);
    setOptions(p.optionGroups.map((g) => g.values[0]));
    setQuantity("1");
    setQuantityEdited(false);
    setStockRejection("");
    setCart([]);
    setCartFeedback("");
    setConsent(false);
    setFieldError(null);
    setAmountErrors({ contribution: "", paid: "" });
    setProofError("");
    setShrinkNotice("");
    setError("");
    setContribution((p.minimumCents / 100).toFixed(2));
    setPaymentPlan("full");
    setMethodId(methods[0]?.id ?? "");
    setFormKey((k) => k + 1);
  }

  function requiredFieldMessage(input: HTMLInputElement | HTMLSelectElement) {
    if (input.name === "consent") return "Agree to the privacy notice to continue.";
    if (input.type === "checkbox") return "Tick this box to continue.";
    if (input.type === "file") return "Add a screenshot of your receipt.";
    if (input.validity.typeMismatch) return "Enter a valid email address.";
    const label =
      input.getAttribute("aria-label") ?? input.labels?.[0]?.firstChild?.textContent?.trim();
    return label ? `Complete the ${label} field.` : "Complete this field.";
  }

  /** The first student-form problem in page order, so focus never jumps past an earlier one. */
  function firstProblem(form: HTMLFormElement) {
    for (const input of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "input, select",
    )) {
      if (input.name === "proof") {
        const message = proofPrecheckError((input as HTMLInputElement).files?.[0]);
        if (message) return { input, message, proof: true };
      }
      if (input.matches(":invalid") && input.id !== "pay-quantity")
        return { input, message: requiredFieldMessage(input), proof: false };
      const identity = p.identityFields.find((f) => input.name === `identity-${f.key}`);
      const mismatch =
        identity &&
        validateStudentDetailAgainstPlaceholder(
          identity.key,
          input.value,
          studentPlaceholders?.[identity.key] ?? "",
        );
      if (mismatch) return { input, message: mismatch, proof: false };
    }
    return null;
  }

  function inlineError(id: string) {
    return fieldError?.id === id ? (
      <PaymentErrorNotice id="pay-field-error" inline focus={false}>
        {fieldError.message}
      </PaymentErrorNotice>
    ) : null;
  }

  function describedField(id: string, helper?: string) {
    const invalid = fieldError?.id === id;
    return {
      "aria-invalid": invalid || undefined,
      "aria-describedby":
        [helper, invalid ? "pay-field-error" : ""].filter(Boolean).join(" ") || undefined,
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOpen(p)) {
      setClosed(true);
      return;
    }
    if (
      !method ||
      !draftChecked ||
      cashLocked ||
      changedAttempt ||
      receiverStale ||
      hasSelectionBlocked ||
      isSending()
    )
      return;
    const source = event.currentTarget;
    const data = new FormData(source);
    // Disabled controls are omitted from FormData. Retry the original answers only.
    if (attempt) {
      for (const [name, value] of Object.entries(attempt.fields)) {
        if (
          name.startsWith("identity-") ||
          name.startsWith("extra-") ||
          name === "transactionReference"
        )
          data.set(name, value);
      }
    }
    setError("");
    setFieldError(null);
    const proofInput = source.elements.namedItem("proof");
    let proof = data.get("proof");
    if (!cash) {
      const problem = firstProblem(source);
      if (problem) {
        const { input, message } = problem;
        if (problem.proof) setProofError(message);
        else setFieldError({ id: input.id || input.name, message });
        input.focus({ preventScroll: true });
        input.scrollIntoView({ block: "center" });
        return;
      }
    }
    let paidCents = 0;
    if (!cash) {
      paidCents = dueCents;
    } else {
      try {
        paidCents = pesosToCents(String(data.get("paid")));
      } catch {
        /* handled with field help below */
      }
    }
    const contributionError = invalidContribution
      ? `Minimum contribution is ${money(p.minimumCents)} per item.`
      : "";
    const paidError =
      paidCents < dueCents || (!cash && paidCents === 0)
        ? `Amount paid must cover ${money(dueCents)}.`
        : "";
    const receiptError =
      cash &&
      data.get("receiptEmailConsent") === "on" &&
      !String(data.get("identity-email") ?? "").trim()
        ? "Enter the payer’s email address or untick the receipt box."
        : "";
    setAmountErrors({ contribution: contributionError, paid: paidError });
    setEmailError(receiptError);
    if (contributionError || receiptError || paidError) {
      if (cash)
        (contributionError
          ? contributionInput
          : receiptError
            ? emailInput
            : paidInput
        ).current?.focus();
      return;
    }
    setBusy(true);
    try {
      const identity = Object.fromEntries(
        p.identityFields.map((f) => [f.key, String(data.get(`identity-${f.key}`) ?? "")]),
      );
      const extras = Object.fromEntries(
        p.extraFields.map((f) => [
          f.id,
          f.type === "checkbox"
            ? data.get(`extra-${f.id}`) === "on"
            : String(data.get(`extra-${f.id}`) ?? ""),
        ]),
      );
      cancelDraftSave();
      const snapshot = cash ? null : (attempt ?? persistDraft(source));
      const clientKey = snapshot ? (snapshot.clientKey ?? crypto.randomUUID()) : undefined;
      const details = {
        payableId: p.id,
        payableVersion: p.version,
        identity,
        extras,
        lines,
        methodId,
        paymentPlan: effectivePlan,
        paidCents,
        transactionReference: String(data.get("transactionReference")),
        consent: data.get("consent") === "on",
        ...(cash ? { receiptEmailConsent: data.get("receiptEmailConsent") === "on" } : {}),
        website: String(data.get("website") ?? ""),
        ...(clientKey ? { clientKey } : {}),
      };
      if (cash) {
        const request = paymentAction({ action: "cash", payableId: p.id, details });
        onCashRequest?.(details, request);
        // The shared action checks the exact payer, lines, method and amount
        // for both single receipts and the class list before it resolves.
        const { submission } = await request;
        setCashLocked(true);
        onSaved?.(submission);
        return;
      }
      if (proof instanceof File) {
        setCompressing(true);
        const {
          file: processed,
          compressed,
          kind,
        } = await compressUploadFile(proof, {
          maxImageBytes: MAX_COMPRESSED_IMAGE_BYTES,
          maxOutputBytes: MAX_PROOF_BYTES,
        });
        setCompressing(false);
        if (compressed) {
          if (kind === "image") {
            const label = processed.type === "image/webp" ? "WebP" : "JPEG";
            setShrinkNotice(
              `Your screenshot was compressed to ${formatBytes(processed.size)} (${label}).`,
            );
          } else if (kind === "pdf") {
            setShrinkNotice(`Your PDF was compressed to ${formatBytes(processed.size)}.`);
          }
        }
        proof = processed;
        if (proof.type.startsWith("image/") && proof.size > MAX_COMPRESSED_IMAGE_BYTES) {
          setProofError(
            "This screenshot is still over 1 MB after compression. Choose a smaller image.",
          );
          return;
        }
        if (proof.size > MAX_PROOF_BYTES) {
          setProofError("This file is over 4 MB. Choose a smaller screenshot or PDF.");
          return;
        }
      }
      // A new receiver or order remounts the report fields while compression is pending.
      if (
        formRef.current !== source ||
        source.elements.namedItem("proof") !== proofInput ||
        ownedDraft.current?.receiverStale
      )
        return;
      if (!isOpen(p)) {
        setClosed(true);
        return;
      }
      const form = new FormData();
      form.set("details", JSON.stringify(details));
      if (proof instanceof File) form.set("proof", proof);
      // Freeze only when a write can actually reach the server, after compression.
      if (!snapshot || !clientKey) return;
      const pending = { ...snapshot, clientKey };
      if (!attempt) {
        setLookupSaved(writeDraft(p.slug, pending, ownedDraft.current));
        ownedDraft.current = pending;
        setDraft(pending);
      }
      setUpload(0);
      const { status, payload } = await postWithProgress("/api/pay/submit", form, (percent) =>
        setUpload(percent),
      );
      if (status < 200 || status >= 300) {
        const message = typeof payload.error === "string" ? payload.error : "";
        if (status >= 500 || status === 408 || status === 0) {
          setError(
            `${message ? message + " " : ""}We couldn't confirm your submission. ${PAYMENT_RETRY_GUIDANCE}`,
          );
          return;
        }
        if (
          payload.code === "payment_details_unavailable" ||
          // Older servers only returned a human-readable conflict.
          (status === 409 &&
            /changed|stale|reload|refresh|out of date|outdated|receiving account/i.test(message)) ||
          (status === 400 &&
            /This payable (?:or privacy notice )?(?:changed|is not open)/i.test(message))
        ) {
          // Keep the original evidence mounted, but never offer this receiver again.
          const saved = writeDraft(p.slug, { ...pending, receiverStale: true }, pending);
          for (const withdraw of receiverConflicts) withdraw(p.slug, pending, saved);
          return;
        }
        if (formRef.current !== source || ownedDraft.current?.receiverStale) return;
        if (!attempt && status >= 400 && status < 500 && message) {
          // A definite first rejection may be corrected. A retry could still have committed earlier.
          ownedDraft.current = writeDraft(p.slug, snapshot, pending) ? snapshot : null;
          setLookupSaved(true);
          setDraft(snapshot);
        }
        if (
          message.startsWith("There is not enough stock for your selected option and quantity.")
        ) {
          setQuantityEdited(true);
          setStockRejection(message);
          return;
        }
        throw new Error(message || "Could not submit payment.");
      }
      // Keep the draft (and its recovery key) until a usable PAY confirmation arrives.
      const confirmation = payload.submission;
      if (
        !isPublicConfirmation(confirmation) ||
        confirmation.totalCents !== dueCents ||
        (confirmation.paymentPlan ?? "full") !== effectivePlan ||
        (effectivePlan === "half" && confirmation.fullTotalCents !== fullDueCents)
      )
        throw new UploadNetworkError("unconfirmed");
      setResult({
        submission: confirmation as PublicPaymentResult,
        recovered: payload.recovered === true,
        attempt: pending,
      });
    } catch (e) {
      if (cash && e instanceof UnconfirmedPayment) {
        setCashLocked(true);
        setError(
          "Cash payment unconfirmed. Do not record it again. Check Submissions by receipt number and student ID before continuing.",
        );
      } else if (e instanceof UploadNetworkError)
        setError(
          e.message === "timeout"
            ? `${PAYMENT_UPLOAD_TIMEOUT} ${PAYMENT_RETRY_GUIDANCE}`
            : `We couldn't confirm your submission. ${PAYMENT_RETRY_GUIDANCE}`,
        );
      else if (e instanceof TypeError && !cash) setError(PAYMENT_CONNECTION_ERROR);
      else
        setError(
          `${e instanceof Error ? e.message : "Could not submit payment. Please try again."}`,
        );
    } finally {
      setBusy(false);
      setCompressing(false);
      setUpload(null);
    }
  }
  if (result)
    return (
      <PaymentResult submission={result.submission} recovered={result.recovered} goods={p.goods} />
    );
  if (closed)
    return (
      <section className="pay-panel" role="status">
        <h2>Submissions are closed</h2>
        {busy && <p>Checking your submission…</p>}
        <p>
          {cash
            ? "Check the collection before recording cash."
            : "Don’t send money. If you already paid, keep your proof and contact the council."}
        </p>
        {p.privacyContact && <p>{p.privacyContact}</p>}
        {recoveryOption}
        {!cash && <Link href="/pay/status">Check payment status with your PAY code</Link>}
      </section>
    );
  if (changedAttempt)
    return (
      <section className="pay-panel pay-restored">
        <h2>Check your earlier payment</h2>
        <p role="alert">
          The receiving account or order may have changed. Don’t send money again. Check your
          original PAY code or contact the council with your proof.
        </p>
        {p.privacyContact && <p>{p.privacyContact}</p>}
        {recoveryOption}
        <Link href="/pay/status">Check payment status with your PAY code</Link>
        {!receiverStale && (
          <>
            <p>
              Start over only if the council confirms the payment was not recorded. This clears your
              saved details and recovery key.
            </p>
            <button
              type="button"
              className="pay-button pay-button--secondary"
              disabled={busy}
              onClick={startOver}
            >
              Start over
            </button>
          </>
        )}
      </section>
    );
  if (!methods.length)
    return (
      <div className="pay-panel">
        <h2>{cash ? "Cash is not enabled" : "Pay at the council office"}</h2>
        <p>
          {cash
            ? "Enable Cash in the payable editor first."
            : "An officer records cash payments and gives you a receipt. Online submissions are not enabled for this payable."}
        </p>
      </div>
    );
  const fields = draft?.fields ?? {};
  const referenceLabel = cash ? "OR / receipt number" : paymentReferenceLabel(method?.kind);
  const paidLabel = cash ? "Amount received (PHP)" : "Amount you sent";
  const timeout = error.startsWith(PAYMENT_UPLOAD_TIMEOUT);
  const verificationWindow = verifyPromise(p.verifyWithinDays);
  const hasSelectionGrid = p.pricing === "variants" || p.pricing === "contribution" || showQuantity;
  const hasStockTracking = p.pricing === "variants" || p.goods;
  const orderTotal = (
    <>
      <p className="pay-total">
        <span>{effectivePlan === "half" ? "Amount due (50% half payment)" : "Total"}</span>
        <strong>
          {invalidContribution
            ? "Enter a valid contribution"
            : hasSelectionBlocked
              ? emptyOrder
                ? "Empty"
                : "Unavailable"
              : money(dueCents)}
        </strong>
      </p>
      {overLimit && <p role="alert">{paymentCorrection}</p>}
      {effectivePlan === "half" && !paymentCorrection && (
        <small>{installmentPreview(fullDueCents, cash)}</small>
      )}
      <small>
        {showQuantity
          ? `You can order up to ${limit} at a time, and ${p.perPayerLimit} in total.`
          : p.perPayerLimit === 1
            ? "Limited to 1 payment per student."
            : `Up to ${p.perPayerLimit} submissions per student.`}
        {hasStockTracking
          ? cash
            ? " We confirm stock when you submit."
            : " Stock can change before you submit; we'll tell you if an item runs out."
          : ""}
      </small>
    </>
  );
  const selectionFields = (
    <fieldset
      className={cash ? "pay-panel" : "pay-panel pay-selection"}
      disabled={busy || !!attempt || cashLocked}
    >
      <legend>{cash ? "Your selection" : "Items"}</legend>
      {hasSelectionGrid && (
        <div className="pay-grid">
          {p.pricing === "variants" &&
            p.optionGroups.map((g, i) => (
              <label key={g.name}>
                {g.name}
                <select
                  value={options[i]}
                  onChange={(e) => {
                    setQuantityEdited(true);
                    setStockRejection("");
                    setCartFeedback("");
                    setOptions(options.map((v, j) => (i === j ? e.target.value : v)));
                    setAmountErrors((old) => ({ ...old, paid: "" }));
                  }}
                >
                  {g.values.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            ))}
          {p.pricing === "contribution" &&
            (cash ? (
              <label>
                {showQuantity ? "Contribution per item (PHP)" : "Contribution (PHP)"}
                <input
                  id="pay-contribution"
                  ref={contributionInput}
                  aria-label={showQuantity ? "Contribution per item (PHP)" : "Contribution (PHP)"}
                  inputMode="decimal"
                  aria-invalid={invalidContribution || !!amountErrors.contribution}
                  aria-describedby="pay-contribution-help"
                  required
                  value={contribution}
                  onChange={(e) => {
                    setContribution(e.target.value);
                    setAmountErrors((old) => ({ ...old, contribution: "" }));
                  }}
                />
                <small id="pay-contribution-help">
                  {amountErrors.contribution ||
                    (showQuantity
                      ? `Minimum contribution is ${money(p.minimumCents)} per item.`
                      : `Minimum contribution is ${money(p.minimumCents)}.`)}
                </small>
              </label>
            ) : (
              <div className="pay-static-field">
                <span className="pay-static-label" id="pay-contribution-label">
                  {showQuantity ? "Contribution per item (PHP)" : "Contribution (PHP)"}
                </span>
                <output
                  id="pay-contribution"
                  className="pay-static-value"
                  aria-labelledby="pay-contribution-label"
                  aria-describedby="pay-contribution-help"
                >
                  {money(p.minimumCents)}
                </output>
                <small id="pay-contribution-help">
                  {showQuantity
                    ? `Fixed contribution of ${money(p.minimumCents)} per item.`
                    : `Fixed contribution of ${money(p.minimumCents)}.`}
                </small>
              </div>
            ))}
          {showQuantity && (
            <label>
              <span>
                Quantity{" "}
                {remaining !== null && !cash && (
                  <small className="pay-stock" id="pay-stock">
                    {remaining} left
                  </small>
                )}
              </span>
              <input
                id="pay-quantity"
                type="number"
                aria-label="Quantity"
                aria-invalid={!!quantityError || undefined}
                aria-describedby={
                  [
                    remaining !== null && !cash ? "pay-stock" : "",
                    quantityError ? "pay-quantity-error" : "",
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                min="1"
                max={cartActive ? Math.max(1, pickerMaxAddable) : maxQuantity}
                required
                value={quantityText}
                onChange={(e) => {
                  setQuantityEdited(true);
                  setStockRejection("");
                  setCartFeedback("");
                  setQuantity(e.target.value);
                  setAmountErrors((old) => ({ ...old, paid: "" }));
                }}
              />
              {quantityError && (
                <PaymentErrorNotice
                  id="pay-quantity-error"
                  key={quantityError}
                  inline
                  focus={quantityEdited && quantity >= 1}
                >
                  {quantityError}
                </PaymentErrorNotice>
              )}
            </label>
          )}
        </div>
      )}
      {cartEnabled && (
        <div className="pay-cart-add-row">
          <button
            type="button"
            className="pay-button pay-button--secondary pay-cart-add"
            disabled={busy || !canAddToOrder}
            onClick={handleAddToCart}
          >
            + Add to order
          </button>
          {addToOrderHint && <small className="pay-cart-hint">{addToOrderHint}</small>}
          {cartFeedback && (
            <small className="pay-cart-feedback" role="status" aria-live="polite">
              {cartFeedback}
            </small>
          )}
        </div>
      )}
      {!showQuantity && quantityError && <p role="alert">{quantityError}</p>}
      {p.allowHalfPayment === true && (
        <div className="pay-plan-group">
          <span className="pay-plan-heading" id="pay-plan-label">
            Payment option
          </span>
          <div className="pay-plan-options" role="radiogroup" aria-label="Payment option">
            <label className="pay-plan-option">
              <input
                type="radio"
                name="paymentPlan"
                value="full"
                checked={effectivePlan === "full"}
                onChange={() => {
                  setPaymentPlan("full");
                  setAmountErrors((old) => ({ ...old, paid: "" }));
                }}
              />
              <span className="pay-plan-copy">
                <span className="pay-plan-title">Full payment (100%)</span>
                <strong className="pay-plan-amount">
                  {!paymentCorrection && Number.isFinite(fullDueCents) ? money(fullDueCents) : "—"}
                </strong>
              </span>
            </label>
            <label className="pay-plan-option">
              <input
                type="radio"
                name="paymentPlan"
                value="half"
                checked={effectivePlan === "half"}
                onChange={() => {
                  setPaymentPlan("half");
                  setAmountErrors((old) => ({ ...old, paid: "" }));
                }}
              />
              <span className="pay-plan-copy">
                <span className="pay-plan-title">Half payment (50%)</span>
                <strong className="pay-plan-amount">
                  {!paymentCorrection && Number.isFinite(halfDueCents) ? money(halfDueCents) : "—"}
                </strong>
              </span>
            </label>
          </div>
        </div>
      )}
      {cash ? (
        orderTotal
      ) : (
        <div className="pay-order-slip">
          <div className="pay-order-slip__head">
            <strong>Order summary</strong>
            {cartActive && (
              <span className="pay-cart-count">
                {cartTotalQty} of {limit} {limit === 1 ? "item" : "items"}
              </span>
            )}
          </div>
          {cartActive ? (
            <>
              <ul className="pay-cart-list" aria-label="Items in your order">
                {cart.map((item) => {
                  const label = cartItemLabel(item.options);
                  const itemRemaining = variantRemainingStock(p, item.variantId, stock);
                  const canIncrease =
                    cartTotalQty < limit &&
                    (itemRemaining === null || item.quantity < itemRemaining);
                  const lineCents = item.unitCents * item.quantity;
                  return (
                    <li key={item.variantId} className="pay-cart-item">
                      <div className="pay-cart-item__top">
                        <div className="pay-cart-item__info">
                          <span className="pay-cart-item__label">{label}</span>
                          <small className="pay-cart-item__unit">
                            {money(item.unitCents)} each
                          </small>
                        </div>
                        <button
                          type="button"
                          className="pay-cart-remove"
                          aria-label={`Remove ${label}`}
                          disabled={busy}
                          onClick={() => handleRemoveCart(item.variantId)}
                        >
                          <span aria-hidden="true">×</span>
                        </button>
                      </div>
                      <div className="pay-cart-item__bottom">
                        <div
                          className="pay-cart-stepper"
                          role="group"
                          aria-label={`Quantity for ${label}`}
                        >
                          <button
                            type="button"
                            className="pay-cart-step"
                            aria-label={`Decrease quantity for ${label}`}
                            disabled={busy || item.quantity <= 1}
                            onClick={() => handleStepCart(item.variantId, -1)}
                          >
                            <span aria-hidden="true">−</span>
                          </button>
                          <span className="pay-cart-qty">{item.quantity}</span>
                          <button
                            type="button"
                            className="pay-cart-step"
                            aria-label={`Increase quantity for ${label}`}
                            disabled={busy || !canIncrease}
                            onClick={() => handleStepCart(item.variantId, 1)}
                          >
                            <span aria-hidden="true">+</span>
                          </button>
                        </div>
                        <strong className="pay-cart-item__subtotal">{money(lineCents)}</strong>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {cartValidationError && (
                <PaymentErrorNotice
                  id="pay-cart-error"
                  key={cartValidationError}
                  inline
                  focus={false}
                >
                  {cartValidationError}
                </PaymentErrorNotice>
              )}
              {!paymentCorrection && p.allowHalfPayment === true && (
                <dl>
                  <div>
                    <dt>Plan</dt>
                    <dd>{effectivePlan === "half" ? "Half payment" : "Full payment"}</dd>
                  </div>
                </dl>
              )}
            </>
          ) : (
            !paymentCorrection &&
            (p.pricing === "variants" || showQuantity || p.allowHalfPayment === true) && (
              <dl>
                {p.pricing === "variants" &&
                  p.optionGroups.map((group, index) => (
                    <div key={group.name}>
                      <dt>{group.name}</dt>
                      <dd>{options[index]}</dd>
                    </div>
                  ))}
                {showQuantity && (
                  <div>
                    <dt>Quantity</dt>
                    <dd>{quantity}</dd>
                  </div>
                )}
                {p.allowHalfPayment === true && (
                  <div>
                    <dt>Plan</dt>
                    <dd>{effectivePlan === "half" ? "Half payment" : "Full payment"}</dd>
                  </div>
                )}
              </dl>
            )
          )}
          {orderTotal}
        </div>
      )}
    </fieldset>
  );
  const identityFields = (
    <fieldset className="pay-panel" disabled={busy || !!attempt || cashLocked}>
      <legend>{cash ? "Payer details" : "Your details"}</legend>
      <div className="pay-grid">
        {p.identityFields.map((f) => (
          <Fragment key={f.key}>
            <label>
              {IDENTITY_FIELDS[f.key]}
              {f.required ? " *" : " (optional)"}
              <input
                name={`identity-${f.key}`}
                type={f.key === "email" ? "email" : f.key === "mobile" ? "tel" : "text"}
                placeholder={
                  studentPlaceholders?.[f.key]?.trim() || STUDENT_DETAIL_PLACEHOLDER_EXAMPLES[f.key]
                }
                required={f.required}
                maxLength={f.key === "studentId" ? 40 : 160}
                autoComplete={f.key === "name" ? "name" : f.key === "email" ? "email" : "off"}
                defaultValue={fields[`identity-${f.key}`]}
                {...(f.key === "email" && cash
                  ? {
                      ref: emailInput,
                      "aria-invalid": emailError ? true : undefined,
                      "aria-describedby": emailError ? "pay-email-error" : undefined,
                      onChange: () => setEmailError(""),
                    }
                  : describedField(
                      `identity-${f.key}`,
                      f.key === "email" && f.required ? "pay-receipt-email-help" : undefined,
                    ))}
              />
              {inlineError(`identity-${f.key}`)}
              {f.key === "email" && cash && emailError && (
                <small id="pay-email-error" className="pay-error">
                  {emailError}
                </small>
              )}
              {!cash && f.key === "email" && f.required && (
                <small id="pay-receipt-email-help">
                  We’ll email your receipt after an officer verifies your payment. The email doesn’t
                  include your payment proof.
                </small>
              )}
            </label>
            {cash && f.key === "email" && (
              <label className="pay-check">
                <input
                  name="receiptEmailConsent"
                  type="checkbox"
                  disabled={busy}
                  onChange={() => setEmailError("")}
                  aria-describedby="pay-receipt-email-help"
                />
                <span>
                  Email the payer a receipt (the payer agreed)
                  <small id="pay-receipt-email-help">
                    We only use your email for this receipt. It won&apos;t include your proof of
                    payment.
                  </small>
                </span>
              </label>
            )}
          </Fragment>
        ))}
        {p.extraFields.map((f) => (
          <label key={f.id} className={f.type === "checkbox" ? "pay-check" : ""}>
            {f.type === "checkbox" ? (
              <>
                <input
                  name={`extra-${f.id}`}
                  {...describedField(`extra-${f.id}`)}
                  type="checkbox"
                  required={f.required}
                  defaultChecked={fields[`extra-${f.id}`] === "on"}
                />
                <span>
                  {f.label}
                  {f.required ? " *" : ""}
                  {inlineError(`extra-${f.id}`)}
                </span>
              </>
            ) : (
              <>
                {f.label}
                {f.required ? " *" : " (optional)"}
                {f.type === "select" ? (
                  <select
                    name={`extra-${f.id}`}
                    {...describedField(`extra-${f.id}`)}
                    required={f.required}
                    defaultValue={fields[`extra-${f.id}`] ?? ""}
                  >
                    <option value="">Choose…</option>
                    {f.options.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    name={`extra-${f.id}`}
                    {...describedField(`extra-${f.id}`)}
                    placeholder={`Enter ${f.label.toLowerCase()}`}
                    maxLength={500}
                    required={f.required}
                    defaultValue={fields[`extra-${f.id}`]}
                  />
                )}
                {inlineError(`extra-${f.id}`)}
              </>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <form
      className={cash ? "pay-form" : "pay-form pay-form--student"}
      method="post"
      onSubmit={submit}
      onInput={() => {
        draftDirty.current = true;
        saveDraftSoon();
      }}
      onChange={(event) => {
        draftDirty.current = true;
        const field: EventTarget = event.target;
        if (
          (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) &&
          fieldError?.id === (field.id || field.name)
        )
          setFieldError(null);
        saveDraftSoon();
      }}
      noValidate={!cash}
      ref={formRef}
      key={formKey}
    >
      {receiverStale ? (
        <div className="pay-panel pay-restored">
          <PaymentErrorNotice>
            The receiving account or collection details may have changed. Don’t send money again.
            Keep your proof and contact the council before continuing. Reload to check the latest
            details.
          </PaymentErrorNotice>
          {p.privacyContact && <p>{p.privacyContact}</p>}
          {recoveryOption}
          <Link href="/pay/status">Check payment status with your PAY code</Link>
        </div>
      ) : (
        (restored || attempt) &&
        !cash && (
          <div className="pay-panel pay-restored" role="status">
            <p>
              {draft?.clientKey
                ? "If you already sent money, don't pay again. Check for your original PAY code first. To retry the same submission, attach your proof and review the privacy notice. Start over only if the council confirms nothing was recorded. This clears your recovery key."
                : "We kept what you typed before you left this page. Check it, then continue."}
            </p>
            {recoveryOption}
            <Link href="/pay/status">Check payment status with your PAY code</Link>
            <button
              type="button"
              className="pay-button pay-button--secondary"
              disabled={busy}
              onClick={startOver}
            >
              Start over
            </button>
          </div>
        )
      )}
      {cash ? (
        <>
          {selectionFields}
          {identityFields}
        </>
      ) : (
        <div className="pay-order-grid">
          {identityFields}
          {selectionFields}
        </div>
      )}
      <fieldset
        className="pay-panel"
        disabled={busy || cashLocked}
        hidden={receiverStale}
        aria-describedby={
          !cash && !receiverStale && p.allowHalfPayment === true ? "pay-balance-note" : undefined
        }
      >
        <legend>
          {cash
            ? "Cash receipt"
            : draft?.clientKey || !method || paymentCorrection
              ? "Payment details"
              : "Send your payment"}
        </legend>
        {receiverStale ? null : cash ? (
          <>
            <label>
              Payment method
              <select value={methodId} onChange={(e) => setMethodId(e.target.value)}>
                {methods.map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            {method && !paymentCorrection && (
              <div className="pay-instructions">
                <strong>{method.accountName}</strong>
                {method.accountNumber && (
                  <span className="pay-reference">{method.accountNumber}</span>
                )}
                <p>{method.instructions}</p>
              </div>
            )}
          </>
        ) : (
          <>
            {p.allowHalfPayment === true && (
              <p id="pay-balance-note">
                You can’t settle a remaining balance by placing another order here. If you already
                paid, bring your receipt to the council and confirm how to settle any balance before
                sending more money.
              </p>
            )}
            {!method && (
              <p role="alert">
                We couldn’t confirm the previous receiving account. Choose a payment method and
                check the account details. If you already paid, contact the council before
                continuing. Don’t send money again.
              </p>
            )}
            {methods.length === 1 && method && !restored ? (
              <p className="pay-method-single">
                Pay with <strong>{methods[0].label}</strong>
              </p>
            ) : (
              <div className="pay-methods" role="radiogroup" aria-label="Payment method">
                {methods.map((m) => (
                  <label key={m.id}>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value={m.id}
                      disabled={!!attempt}
                      checked={m.id === methodId}
                      onChange={() => setMethodId(m.id)}
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            )}
            {draftChecked &&
              method &&
              !paymentCorrection &&
              (draft?.clientKey ? (
                <details>
                  <summary>Review transfer details. Already paid? Don’t send money again.</summary>
                  <PayTo key={method.id} method={method} dueCents={dueCents} />
                </details>
              ) : (
                <PayTo key={method.id} method={method} dueCents={dueCents} />
              ))}
            {draftChecked && method && !attempt && !paymentCorrection && p.instructions && (
              <p className="pay-collection-instructions">{p.instructions}</p>
            )}
          </>
        )}
      </fieldset>
      <fieldset
        className="pay-panel"
        disabled={busy || cashLocked || receiverStale}
        key={cash ? "cash" : JSON.stringify([methodId, orderKey])}
      >
        {!cash && <legend>Report your payment</legend>}
        <div className={cash ? "pay-grid" : "pay-grid pay-report-fields"}>
          <label>
            <span>{referenceLabel}</span>
            <input
              name="transactionReference"
              aria-label={referenceLabel}
              placeholder={transactionReferencePlaceholder(method?.kind, cash)}
              required
              maxLength={100}
              autoComplete="off"
              {...describedField("transactionReference")}
              readOnly={!!attempt}
              defaultValue={
                draft &&
                method &&
                draft.orderKey === orderKey &&
                restoredMethodId(p, draft) === methodId
                  ? fields.transactionReference
                  : ""
              }
            />
            {inlineError("transactionReference")}
          </label>
          {cash ? (
            <label>
              <span>{paidLabel}</span>
              <input
                name="paid"
                aria-label={paidLabel}
                ref={paidInput}
                aria-invalid={!!amountErrors.paid}
                aria-describedby="pay-paid-help"
                inputMode="decimal"
                required
                defaultValue={!paymentCorrection ? amountDue : ""}
                key={paymentCorrection || orderKey}
                onChange={() => setAmountErrors((old) => ({ ...old, paid: "" }))}
              />
              <small id="pay-paid-help">
                {(paymentCorrection ? "Check your selection above." : "") ||
                  amountErrors.paid ||
                  `Enter the cash you received from the payer. The amount due is ${money(dueCents)}.`}
              </small>
            </label>
          ) : (
            <div className="pay-static-field">
              <span className="pay-static-label" id="pay-paid-label">
                {effectivePlan === "half" ? "Amount to pay (50% half)" : "Amount to pay"}
              </span>
              <output
                id="pay-paid-display"
                className="pay-static-value"
                aria-labelledby="pay-paid-label"
                aria-describedby={
                  paymentCorrection || effectivePlan === "half" ? "pay-paid-help" : undefined
                }
              >
                {!paymentCorrection ? money(dueCents) : "—"}
              </output>
              {(paymentCorrection || effectivePlan === "half") && (
                <small id="pay-paid-help">
                  {paymentCorrection
                    ? "Check your selection above."
                    : `Half payment (50% of ${money(fullDueCents)})`}
                </small>
              )}
            </div>
          )}
        </div>
        {!cash && <input type="hidden" name="paid" value={!paymentCorrection ? amountDue : ""} />}
        {!cash && (
          <label>
            Screenshot of your receipt
            <input
              name="proof"
              aria-label="Screenshot of your receipt"
              aria-invalid={!!proofError || fieldError?.id === "proof" || undefined}
              aria-describedby={`pay-proof-help ${
                proofError ? "pay-proof-error" : fieldError?.id === "proof" ? "pay-field-error" : ""
              }`.trim()}
              onChange={(e) => {
                const file = e.target.files?.[0];
                setShrinkNotice("");
                setProofError(proofPrecheckError(file));
              }}
              type="file"
              accept="image/*,application/pdf"
              required
            />
            <small id="pay-proof-help">
              Show the amount, reference number, date, and receiving account.
            </small>
            {inlineError("proof")}
            {proofError && (
              <PaymentErrorNotice id="pay-proof-error" inline>
                {proofError}
              </PaymentErrorNotice>
            )}
            {shrinkNotice && <small role="status">{shrinkNotice}</small>}
          </label>
        )}
      </fieldset>
      <section className="pay-panel" aria-labelledby="payment-privacy-heading">
        <h2 id="payment-privacy-heading">Data privacy notice</h2>
        {cash ? (
          <>
            <p>{privacySummary(p)}</p>
            <details className="pay-privacy-full">
              <summary>Read the full privacy notice</summary>
              {privacy.paragraphs.map((paragraph, i) => (
                <p key={i}>{paragraph}</p>
              ))}
              {p.privacyNoticeUrl && (
                <a href={p.privacyNoticeUrl} target="_blank" rel="noreferrer">
                  Open the council&apos;s full privacy notice
                </a>
              )}
            </details>
            <label className="pay-check">
              <input name="consent" type="checkbox" required disabled={busy || cashLocked} />
              {privacy.statement}
            </label>
          </>
        ) : (
          <PrivacyDisclosure
            summary={
              p.privacySummary?.trim() ||
              "The FTE SSC uses your details and receipt to check this payment and contact you about it."
            }
            fields={[
              { label: "Who collects", value: "FTE SSC" },
              {
                label: "Why",
                value: [privacy.paragraphs[0], p.privacyBasisNotice].filter(Boolean).join(" "),
              },
              { label: "How long we keep it", value: p.retentionNotice },
              { label: "Who receives it", value: privacy.paragraphs[2] },
              {
                label: "Your rights and contact",
                value: [p.privacyContact, privacy.paragraphs[5]].filter(Boolean).join(" "),
              },
              { label: "Version", value: String(p.version) },
            ]}
            consentLabel={
              p.privacyBasis === "notice" ? "I acknowledge the privacy notice above." : undefined
            }
            consentId="pay-consent"
            describedById="pay-privacy-description"
            checked={consent}
            onChange={setConsent}
            disabled={busy || receiverStale}
            invalid={fieldError?.id === "pay-consent"}
            errorId={fieldError?.id === "pay-consent" ? "pay-field-error" : undefined}
          >
            {p.privacyNoticeUrl && (
              <a href={p.privacyNoticeUrl} target="_blank" rel="noreferrer">
                Open the council&apos;s full privacy notice
              </a>
            )}
          </PrivacyDisclosure>
        )}
        {inlineError("pay-consent")}
      </section>
      <label className="pay-honeypot" aria-hidden="true">
        Website
        <input name="website" tabIndex={-1} autoComplete="off" />
      </label>
      {!cash && !receiverStale && (
        <p className="pay-draft-note" id="pay-submit-note">
          An officer will check your proof. Use your PAY code to track the review. Submitting won’t
          charge you.
          {verificationWindow ? ` ${verificationWindow}` : ""}
        </p>
      )}
      {(compressing || upload !== null) && (
        <div className="pay-upload" role="status">
          <progress max={100} value={upload ?? undefined} aria-label="Upload progress" />
          <span>
            {upload === null
              ? "Compressing file…"
              : upload < 100
                ? `Uploading ${Math.floor(upload / 25) * 25}%…`
                : "Checking your submission…"}
          </span>
        </div>
      )}
      {error && (
        <PaymentErrorNotice key={error}>
          {error}
          {!cash && !timeout && error !== PAYMENT_CONNECTION_ERROR && (
            <>
              {" "}
              For payment questions or corrections: {p.privacyContact}{" "}
              <Link href="/pay/status">Check payment status</Link>.
            </>
          )}
        </PaymentErrorNotice>
      )}
      <button
        className="pay-button"
        type="submit"
        aria-describedby={!cash && !receiverStale ? "pay-submit-note" : undefined}
        disabled={
          busy || cashLocked || !draftChecked || !method || receiverStale || hasSelectionBlocked
        }
      >
        {busy ? "Submitting…" : cash ? "Record cash payment" : "Submit payment"}
      </button>
    </form>
  );
}
