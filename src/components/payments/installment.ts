import { halfPaymentCents, money, type publicSubmission } from "@/domain/payments";

type InstallmentRecord = Pick<
  ReturnType<typeof publicSubmission>,
  "paymentPlan" | "paymentStatus" | "reference" | "totalCents" | "fullTotalCents"
>;

// A submission records one order, not a running balance. Never infer how much
// was actually transferred or collected elsewhere from these two amounts.
function matchesPlan(full: number | null, installment: number): full is number {
  return (
    full != null &&
    Number.isSafeInteger(full) &&
    full > 0 &&
    full <= 100_000_000 &&
    halfPaymentCents(full) === installment
  );
}

export function installmentLabel({ fullTotalCents, totalCents }: InstallmentRecord) {
  return matchesPlan(fullTotalCents, totalCents)
    ? `Half payment · Full order value ${money(fullTotalCents)}`
    : "Half payment";
}

function planDifference(full: number | null, installment: number) {
  if (!matchesPlan(full, installment) || full <= installment) return null;
  return money(full - installment);
}

export function installmentPreview(fullCents: number, cash: boolean) {
  const difference = planDifference(fullCents, halfPaymentCents(fullCents));
  const next = cash
    ? "Before accepting cash, confirm with the payer how the council will handle any remaining balance."
    : "Before sending money, ask a council officer how to handle any remaining balance.";
  return [
    difference && `The other half is ${difference}.`,
    next,
    "A new submission creates a separate order.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function installmentGuidance(record: InstallmentRecord) {
  if (
    record.paymentPlan !== "half" ||
    (record.paymentStatus !== "Verified" && record.paymentStatus !== "Pending verification")
  )
    return null;
  const difference = planDifference(record.fullTotalCents, record.totalCents);
  return [
    difference && `The full order value exceeds this installment by ${difference}.`,
    "This record alone cannot confirm your remaining balance.",
    `Show a council officer your original PAY code ${record.reference} and proof of payment before paying again.`,
    "A new submission creates a separate order.",
  ]
    .filter(Boolean)
    .join(" ");
}
