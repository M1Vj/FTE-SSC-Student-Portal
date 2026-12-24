"use client";

import { CLIENT_KEY, PAYMENT_LABELS, parsePaymentReference, type Payable } from "@/domain/payments";

export const PAYMENT_CONNECTION_ERROR =
  "We couldn't reach the server. Check your connection and try again.";
export const PAYMENT_UPLOAD_TIMEOUT =
  "Upload is taking too long. Check your connection and try again; your details are kept.";
export const PAYMENT_RETRY_GUIDANCE =
  "Don't pay again. Keep the same student ID and transaction reference, then press Submit payment again. If we already received your proof, we'll show your original PAY code.";

export type PaymentCartItem = {
  variantId: string;
  options: string[];
  quantity: number;
  unitCents: number;
};

export type PaymentDraft = {
  v: 1;
  payableId?: string;
  payableVersion?: number;
  clientKey?: string;
  options?: string[];
  quantity?: number;
  cart?: PaymentCartItem[];
  contribution?: string;
  paymentPlan?: "full" | "half";
  methodId?: string;
  fields: Record<string, string>;
  paid?: string;
  paidKey?: string;
};

export const MAX_CART_LINES = 20;

// The editor can change the account behind a method ID. A saved version binds
// the choice to the original receiver without storing account details here.
export function restoredMethodId(payable: Payable, draft: PaymentDraft): string {
  if (draft.payableId !== payable.id || draft.payableVersion !== payable.version) return "";
  return payable.methods.find((m) => m.kind !== "cash" && m.id === draft.methodId)?.id ?? "";
}

export function cartItemLabel(options: string[]): string {
  return options.join(" · ");
}

export function cartTotalQuantity(cart: PaymentCartItem[]): number {
  return cart.reduce((sum, item) => sum + item.quantity, 0);
}

export function cartSubtotalCents(cart: PaymentCartItem[]): number {
  return cart.reduce((sum, item) => sum + item.unitCents * item.quantity, 0);
}

export function variantRemainingStock(
  payable: Payable,
  variantId: string,
  stock?: Record<string, number>,
): number | null {
  const variant = payable.variants.find((v) => v.id === variantId);
  if (!variant) return 0;
  return stock?.[variant.id] ?? variant.stock;
}

export function maxAddableForVariant(
  payable: Payable,
  cart: PaymentCartItem[],
  variantId: string,
  stock?: Record<string, number>,
): number {
  const variant = payable.variants.find((v) => v.id === variantId);
  if (!variant) return 0;
  const remaining = stock?.[variant.id] ?? variant.stock;
  const currentInCart = cart.find((item) => item.variantId === variantId)?.quantity ?? 0;
  const remainingOrderCapacity = Math.max(0, payable.maxQuantity - cartTotalQuantity(cart));
  const remainingVariantCapacity =
    remaining === null ? remainingOrderCapacity : Math.max(0, remaining - currentInCart);
  return Math.min(remainingOrderCapacity, remainingVariantCapacity);
}

export function addCartItem(
  payable: Payable,
  cart: PaymentCartItem[],
  variantId: string,
  quantity: number,
  stock?: Record<string, number>,
):
  | { ok: true; cart: PaymentCartItem[]; label: string; merged: boolean }
  | { ok: false; cart: PaymentCartItem[]; reason: string } {
  const variant = payable.variants.find((v) => v.id === variantId);
  if (!variant) {
    return { ok: false, cart, reason: "This option is unavailable." };
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    return { ok: false, cart, reason: "Enter a whole quantity of at least 1." };
  }
  const existingIndex = cart.findIndex((item) => item.variantId === variantId);
  if (existingIndex === -1 && cart.length >= MAX_CART_LINES) {
    return {
      ok: false,
      cart,
      reason: `You can include up to ${MAX_CART_LINES} different options per order.`,
    };
  }
  const maxAddable = maxAddableForVariant(payable, cart, variantId, stock);
  if (quantity > maxAddable) {
    const remaining = stock?.[variant.id] ?? variant.stock;
    const currentInCart = existingIndex === -1 ? 0 : cart[existingIndex]!.quantity;
    const totalCartQty = cartTotalQuantity(cart);
    if (totalCartQty >= payable.maxQuantity) {
      return {
        ok: false,
        cart,
        reason: `Max ${payable.maxQuantity} items per order reached.`,
      };
    }
    if (remaining !== null && remaining - currentInCart <= 0) {
      return {
        ok: false,
        cart,
        reason:
          remaining === 0 ? "This option is sold out." : `Only ${remaining} left for this option.`,
      };
    }
    return {
      ok: false,
      cart,
      reason:
        remaining !== null && remaining - currentInCart < payable.maxQuantity - totalCartQty
          ? `Only ${maxAddable} more left for this option.`
          : `You can add up to ${maxAddable} more (max ${payable.maxQuantity} items per order).`,
    };
  }
  const label = cartItemLabel(variant.options);
  if (existingIndex !== -1) {
    const nextCart = cart.map((item, idx) =>
      idx === existingIndex
        ? {
            variantId: variant.id,
            options: [...variant.options],
            quantity: item.quantity + quantity,
            unitCents: variant.priceCents,
          }
        : item,
    );
    return { ok: true, cart: nextCart, label, merged: true };
  }
  const nextCart: PaymentCartItem[] = [
    ...cart,
    {
      variantId: variant.id,
      options: [...variant.options],
      quantity,
      unitCents: variant.priceCents,
    },
  ];
  return { ok: true, cart: nextCart, label, merged: false };
}

export function stepCartItemQuantity(
  payable: Payable,
  cart: PaymentCartItem[],
  variantId: string,
  delta: number,
  stock?: Record<string, number>,
): PaymentCartItem[] {
  const existing = cart.find((item) => item.variantId === variantId);
  if (!existing || !Number.isInteger(delta) || delta === 0) return cart;
  const nextQty = existing.quantity + delta;
  if (nextQty <= 0) {
    return cart.filter((item) => item.variantId !== variantId);
  }
  if (delta > 0) {
    const maxAddable = maxAddableForVariant(payable, cart, variantId, stock);
    if (delta > maxAddable) return cart;
  }
  const variant = payable.variants.find((v) => v.id === variantId);
  return cart.map((item) =>
    item.variantId === variantId
      ? {
          ...item,
          options: variant ? [...variant.options] : item.options,
          unitCents: variant ? variant.priceCents : item.unitCents,
          quantity: nextQty,
        }
      : item,
  );
}

export function removeCartItem(cart: PaymentCartItem[], variantId: string): PaymentCartItem[] {
  return cart.filter((item) => item.variantId !== variantId);
}

export function validateCart(
  payable: Payable,
  cart: PaymentCartItem[],
  stock?: Record<string, number>,
): string {
  if (cart.length === 0) return "";
  if (cart.length > MAX_CART_LINES) {
    return `You can include up to ${MAX_CART_LINES} different options per order.`;
  }
  const seen = new Set<string>();
  let totalQty = 0;
  for (const item of cart) {
    if (seen.has(item.variantId)) {
      return "Remove duplicate options from your order before paying.";
    }
    seen.add(item.variantId);
    const variant = payable.variants.find((v) => v.id === item.variantId);
    const label = cartItemLabel(variant ? variant.options : item.options);
    if (!variant) {
      return `${label} is no longer available. Remove it from your order before paying.`;
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      return `Choose a valid quantity for ${label}.`;
    }
    const remaining = stock?.[variant.id] ?? variant.stock;
    if (remaining === 0) {
      return `${label} is sold out. Remove it from your order before paying.`;
    }
    if (remaining !== null && item.quantity > remaining) {
      return `Only ${remaining} left for ${label}. Reduce its quantity before paying.`;
    }
    totalQty += item.quantity;
  }
  if (totalQty > payable.maxQuantity) {
    return `You can order up to ${payable.maxQuantity} items at a time. Remove or reduce items before paying.`;
  }
  return "";
}

export function restoreCartFromDraft(payable: Payable, savedCart: unknown): PaymentCartItem[] {
  if (!Array.isArray(savedCart)) return [];
  const seen = new Set<string>();
  const restored: PaymentCartItem[] = [];
  for (const raw of savedCart) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<PaymentCartItem>;
    if (typeof item.variantId !== "string" || seen.has(item.variantId)) continue;
    if (
      typeof item.quantity !== "number" ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1
    ) {
      continue;
    }
    const variant = payable.variants.find((v) => v.id === item.variantId);
    if (!variant) continue;
    seen.add(item.variantId);
    restored.push({
      variantId: variant.id,
      options: [...variant.options],
      quantity: item.quantity,
      unitCents: variant.priceCents,
    });
    if (restored.length >= MAX_CART_LINES) break;
  }
  return restored;
}

const DRAFT_FIELDS = /^(identity-|extra-|transactionReference$)/;
export const LAST_REFERENCE_KEY = "fte-pay-last-ref";

export function draftKey(slug: string) {
  return `fte-pay-draft:${slug}`;
}

export function readDraft(slug: string): PaymentDraft | null {
  try {
    const raw = sessionStorage.getItem(draftKey(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PaymentDraft;
    if (
      parsed?.v !== 1 ||
      !parsed.fields ||
      typeof parsed.fields !== "object" ||
      Array.isArray(parsed.fields) ||
      Object.values(parsed.fields).some((value) => typeof value !== "string") ||
      (parsed.options != null && !Array.isArray(parsed.options)) ||
      (parsed.clientKey != null &&
        (typeof parsed.clientKey !== "string" || !CLIENT_KEY.test(parsed.clientKey)))
    )
      return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeDraft(slug: string, draft: PaymentDraft) {
  try {
    sessionStorage.setItem(draftKey(slug), JSON.stringify(draft));
  } catch {
    /* Private mode or full storage: the form still works without a draft. */
  }
}

export function clearDraft(slug: string) {
  try {
    sessionStorage.removeItem(draftKey(slug));
  } catch {
    /* ignore */
  }
}

/** Text answers only. Files, consent and the honeypot are never kept. */
export function formFields(form: HTMLFormElement): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [name, value] of new FormData(form)) {
    if (typeof value === "string" && DRAFT_FIELDS.test(name)) fields[name] = value.slice(0, 500);
  }
  return fields;
}

export function rememberReference(reference: string) {
  try {
    sessionStorage.setItem(LAST_REFERENCE_KEY, reference);
  } catch {
    /* ignore */
  }
}

export function lastReference(): string {
  try {
    return sessionStorage.getItem(LAST_REFERENCE_KEY) ?? "";
  } catch {
    return "";
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export class UploadNetworkError extends Error {}

/** POST with upload progress. Resolves for any HTTP status; rejects only on network loss. */
export function postWithProgress(
  url: string,
  body: FormData,
  onProgress: (percent: number) => void,
): Promise<{ status: number; payload: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.responseType = "json";
    request.timeout = 60_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () =>
      resolve({
        status: request.status,
        payload: (request.response as Record<string, unknown> | null) ?? {},
      });
    request.onerror = () => reject(new UploadNetworkError("network"));
    request.onabort = () => reject(new UploadNetworkError("abort"));
    request.ontimeout = () => reject(new UploadNetworkError("timeout"));
    request.send(body);
  });
}

export function formatBytes(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * A 2xx body only counts as a confirmation when it carries a PAY reference and the
 * fields the confirmation screen shows. Anything else keeps the draft for recovery.
 */
export function isPublicConfirmation(value: unknown): value is {
  reference: string;
  payableTitle: string;
  paymentStatus: string;
  totalCents: number;
  verifyWithinDays?: number | null;
  [key: string]: unknown;
} {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.reference === "string" &&
    parsePaymentReference(v.reference) === v.reference &&
    typeof v.payableTitle === "string" &&
    v.payableTitle.trim().length > 0 &&
    typeof v.paymentStatus === "string" &&
    Object.values(PAYMENT_LABELS).includes(v.paymentStatus) &&
    typeof v.totalCents === "number" &&
    Number.isSafeInteger(v.totalCents) &&
    v.totalCents > 0 &&
    (v.paymentPlan == null || v.paymentPlan === "half" || v.paymentPlan === "full") &&
    (v.fulfilmentStatus == null || typeof v.fulfilmentStatus === "string") &&
    (v.createdAt == null || typeof v.createdAt === "string") &&
    (v.name == null || typeof v.name === "string") &&
    (v.studentId == null || typeof v.studentId === "string") &&
    (v.councilContact == null || typeof v.councilContact === "string") &&
    (v.verifyWithinDays == null || Number.isSafeInteger(v.verifyWithinDays)) &&
    (v.receiptEmail == null || typeof v.receiptEmail === "string") &&
    (v.fullTotalCents == null || Number.isSafeInteger(v.fullTotalCents))
  );
}
