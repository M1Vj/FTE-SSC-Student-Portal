"use client";
const REQUEST_TIMEOUT_MS = 15_000;

export class OperatorRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "OperatorRequestError";
  }
}

/** Same-origin JSON transport; never retries a request or stores student data. */
export function createOperatorClient(endpoint: string, fetcher: typeof fetch = fetch) {
  if (
    !endpoint.startsWith("/") ||
    endpoint.startsWith("//") ||
    endpoint.includes("?") ||
    endpoint.includes("#") ||
    /[\\\p{Cc}]/u.test(endpoint)
  )
    throw Error("Invalid setup endpoint.");
  return async (action: string, sessionKey?: string, payload: Record<string, unknown> = {}) => {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    const expired = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        // Abort is best-effort: a mutation may already have committed. Reject the
        // whole read, including body decoding, so the UI can inspect the original
        // operation without accepting a late result or automatically resubmitting.
        reject(new Error("Setup request could not be confirmed. Check the original operation."));
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
    });
    try {
      return await Promise.race([
        (async () => {
          const response = await fetcher(endpoint, {
            method: "POST",
            signal: controller.signal,
            credentials: "same-origin",
            cache: "no-store",
            ...(endpoint.startsWith("/api/admin/clearance/")
              ? { referrerPolicy: "no-referrer" as const }
              : {}),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action, ...(sessionKey ? { sessionKey } : {}), ...payload }),
          });
          if (!response.ok) {
            const errorBody: unknown = await response.json().catch(() => null);
            const rawError =
              errorBody && typeof errorBody === "object" && !Array.isArray(errorBody)
                ? (errorBody as { error?: unknown }).error
                : undefined;
            const trimmed = typeof rawError === "string" ? rawError.trim() : "";
            const message =
              trimmed.length > 0 && trimmed.length <= 300 && !/[\p{Cc}\p{Cf}]/u.test(trimmed)
                ? trimmed
                : "Setup request could not be confirmed.";
            throw new OperatorRequestError(message, response.status);
          }
          const value: unknown = await response.json();
          if (!value || typeof value !== "object" || Array.isArray(value))
            throw Error("Invalid setup response.");
          const data = value as { sessionKey?: unknown; result?: unknown };
          if (
            typeof data.sessionKey !== "string" ||
            !/^[a-f0-9]{64}$/.test(data.sessionKey) ||
            (sessionKey && data.sessionKey !== sessionKey) ||
            !Object.hasOwn(data, "result")
          )
            throw Error("Setup session changed. Sign in again.");
          return { sessionKey: data.sessionKey, result: data.result };
        })(),
        expired,
      ]);
    } finally {
      clearTimeout(timeout!);
    }
  };
}
