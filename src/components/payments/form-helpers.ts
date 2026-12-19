"use client";

import { parsePaymentReference } from "@/domain/payments";

export const PAYMENT_CONNECTION_ERROR =
  "We couldn't reach the server. Check your connection and try again.";
export const PAYMENT_UPLOAD_TIMEOUT =
  "Upload is taking too long. Check your connection and try again; your details are kept.";

export type PaymentDraft = {
  v: 1;
  clientKey?: string;
  options?: string[];
  quantity?: number;
  contribution?: string;
  paymentPlan?: "full" | "half";
  methodId?: string;
  fields: Record<string, string>;
  paid?: string;
  paidKey?: string;
};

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
    return parsed && parsed.v === 1 && typeof parsed.fields === "object" ? parsed : null;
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
  verifyWithinDays: number | null;
  [key: string]: unknown;
} {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.reference === "string" &&
    parsePaymentReference(v.reference) === v.reference &&
    typeof v.payableTitle === "string" &&
    typeof v.paymentStatus === "string" &&
    typeof v.totalCents === "number" &&
    Number.isFinite(v.totalCents)
  );
}
