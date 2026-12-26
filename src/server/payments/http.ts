import "server-only";
import {
  allowedRequestOriginForAccount,
  trustedClientThrottleKey,
  consumeWriteAttempt,
} from "@/lib/auth/local-auth";
import { getAdminActor } from "@/server/admin/actor";
import { isAllowedRequestOrigin, resolveRequestOrigin } from "@/lib/auth/request-origin";
import { resolvePrimaryAccounts } from "@/server/admin/primary-accounts";
import { readOfficerSessionCookie, resolveOfficerSession } from "@/server/admin/admin-accounts";
import { MAX_PROOF_BYTES, PaymentError } from "@/domain/payments";
import { paymentBackend, consumePublicPaymentRate } from "./store";
import { readBoundedJson } from "@/lib/auth/api-input";

export const PAYMENT_HEADERS = {
  "Cache-Control": "no-store, private",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};
export function paymentFailure(error: unknown): Response {
  return Response.json(
    {
      ...(error instanceof PaymentError && error.code && { code: error.code }),
      error:
        error instanceof PaymentError
          ? error.message
          : "Payments are temporarily unavailable. Please try again later.",
    },
    { status: error instanceof PaymentError ? error.status : 503, headers: PAYMENT_HEADERS },
  );
}
export async function paymentJson(request: Request, max: number): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await readBoundedJson(request, max);
  } catch {
    throw new PaymentError("Submit valid payment details within the size limit.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new PaymentError("Submit valid payment details.");
  return body as Record<string, unknown>;
}
type RateState = { start: number; count: number };
type RateGlobal = typeof globalThis & { __ftePaymentRates?: Map<string, RateState> };
export function checkPaymentRate(namespace: string, key: string, now = Date.now()): boolean {
  const g = globalThis as RateGlobal,
    rates = (g.__ftePaymentRates ??= new Map());
  for (const [k, v] of rates) if (now - v.start >= 60_000) rates.delete(k);
  const take = (k: string, limit: number) => {
    const old = rates.get(k),
      state = old && now - old.start < 60_000 ? old : { start: now, count: 0 };
    rates.set(k, state);
    state.count += 1;
    return state.count <= limit;
  };
  return (
    take(`${namespace}:${key}`, namespace === "lookup" ? 20 : 8) && take(`${namespace}:global`, 120)
  );
}
export async function checkPublicRequest(request: Request, namespace: string) {
  if (!isAllowedRequestOrigin(request.headers.get("origin"), request.headers.get("host")))
    throw new PaymentError("Reload the payments page and try again.", 403);
  const key = trustedClientThrottleKey(
    request.headers.get("x-forwarded-for"),
    request.headers.get("x-real-ip"),
  );
  const allowed =
    paymentBackend().mode === "live"
      ? await consumePublicPaymentRate(namespace, key)
      : checkPaymentRate(namespace, key);
  if (!allowed) throw new PaymentError("Too many requests. Wait a minute and try again.", 429);
}
export async function paymentAdmin(
  request: Request,
  mutation = false,
  section: "payments" | "settings" | "super" = "payments",
): Promise<string> {
  const actor = await getAdminActor();
  const officer = actor ? null : await resolveOfficerSession(await readOfficerSessionCookie());
  if (section === "super" && !actor)
    throw new PaymentError("Only a council admin can manage SMTP.", officer ? 403 : 401);
  if (!actor && !officer) throw new PaymentError("Sign in as a Payments officer.", 401);
  if (!actor && section !== "super" && !officer?.sections.includes(section))
    throw new PaymentError(
      section === "payments" ? "Payments access is required." : "Settings access is required.",
      403,
    );
  if (mutation) {
    const host = request.headers.get("host");
    const origin = request.headers.get("origin");
    const requestOrigin = resolveRequestOrigin(host);
    const accounts = actor && requestOrigin ? await resolvePrimaryAccounts(requestOrigin) : [];
    const actorAccounts = accounts.filter((a) => (a.email || a.username) === actor?.actor);
    const account = actorAccounts.length === 1 ? actorAccounts[0] : undefined;
    if (
      !isAllowedRequestOrigin(origin, host) ||
      (actor && (!account || !allowedRequestOriginForAccount(account, origin, host)))
    )
      throw new PaymentError("This request origin is not allowed.", 403);
    if (
      !consumeWriteAttempt(
        "admin-payments",
        Date.now(),
        trustedClientThrottleKey(
          request.headers.get("x-forwarded-for"),
          request.headers.get("x-real-ip"),
        ),
      )
    )
      throw new PaymentError("Too many changes. Wait a moment and try again.", 429);
  }
  return actor?.actor ?? officer!.email;
}
export async function paymentMultipart(request: Request): Promise<FormData> {
  const max = MAX_PROOF_BYTES + 65536;
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > max))
    throw new PaymentError("Proof must be no larger than 4 MiB.", 413);
  if (!request.body) throw new PaymentError("Submit payment details and proof.");
  const reader = request.body.getReader(),
    chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      total += item.value.byteLength;
      if (total > max) {
        await reader.cancel();
        throw new PaymentError("Proof must be no larger than 4 MiB.", 413);
      }
      chunks.push(item.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return await new Response(Buffer.concat(chunks), {
      headers: { "Content-Type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    throw new PaymentError("Submit valid payment details and proof.");
  }
}
