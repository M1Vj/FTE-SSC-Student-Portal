import "server-only";

export type AdminMode = "live" | "sandbox";

export type AdminErrorCode =
  | "unauthorized"
  | "forbidden"
  | "forbidden_origin"
  | "rate_limited"
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "upstream_error";

export type AdminError = {
  code: AdminErrorCode;
  message: string;
  fieldErrors?: Record<string, string>;
  mutationApplied?: true;
};

export type AdminResult<T> =
  | { ok: true; mode: AdminMode; data: T }
  | { ok: false; error: AdminError };

export function ok<T>(mode: AdminMode, data: T): AdminResult<T> {
  return { ok: true, mode, data };
}

export function fail(
  code: AdminErrorCode,
  message: string,
  fieldErrors?: Record<string, string>,
): AdminResult<never> {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(fieldErrors ? { fieldErrors } : {}),
    },
  };
}

export function failAfterMutation(code: AdminErrorCode, message: string): AdminResult<never> {
  return { ok: false, error: { code, message, mutationApplied: true } };
}

// Single error-taxonomy -> HTTP mapping shared by every admin API route, so a
// store-level conflict can never collapse into a generic 5xx again (P1-3).
// Upstream detail stays swallowed: callers map the code, never the message.
// upstream_error is 503 (transient dependency failure, safe to retry), never
// 429: 429 means *this* API throttled the client (backs off via Retry-After),
// while 503 means a downstream dependency failed.
export function adminErrorStatus(code: AdminErrorCode): number {
  switch (code) {
    case "unauthorized":
      return 401;
    case "forbidden":
      return 403;
    case "forbidden_origin":
      return 403;
    case "rate_limited":
      return 429;
    case "invalid_input":
      return 400;
    case "not_found":
      return 404;
    case "conflict":
      return 409;
    case "upstream_error":
      return 503;
  }
}

// Retryable (transient, safe to retry: 429/503) vs fatal (4xx: fix the request
// first). 409 conflict is fatal-by-design: a retry without a fresh read would
// just blind-overwrite again, so clients must re-read before retrying.
export function isRetryableAdminError(code: AdminErrorCode): boolean {
  return code === "rate_limited" || code === "upstream_error";
}

// Matches the rolling 60s write-throttle window in lib/auth/local-auth.ts.
// Send as Retry-After on every 429 so clients back off for a full window.
export const ADMIN_RATE_LIMIT_RETRY_AFTER_SECONDS = 60;
