export const MAX_PROJECT_RECEIPTS = 50;
export const MAX_PROJECT_RECEIPT_LENGTH = 12;
export const UNKNOWN_PROJECT_RECEIPT = "Choose receipts from this term’s expense ledger.";

export type ProjectReceiptFields = {
  linkedReceipts?: readonly string[];
  linkedReceipt?: string;
};

export function readProjectReceipts(
  details:
    | {
        linkedReceipts?: unknown;
        linkedReceipt?: unknown;
      }
    | null
    | undefined,
): readonly string[] {
  if (Array.isArray(details?.linkedReceipts)) {
    return [
      ...new Set(
        details.linkedReceipts.filter(
          (receipt): receipt is string => typeof receipt === "string" && receipt.trim() !== "",
        ),
      ),
    ];
  }
  return typeof details?.linkedReceipt === "string" && details.linkedReceipt.trim()
    ? [details.linkedReceipt]
    : [];
}

export function projectReceiptConflict(name: string): string {
  return `A selected receipt is already linked to “${name}”.`;
}
