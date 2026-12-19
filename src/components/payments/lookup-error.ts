export const LOOKUP_ORIGIN_REFUSAL =
  "We couldn't complete that check from this page. Reload the page and try again.";

export const LOOKUP_RATE_LIMIT = "Too many tries. Wait a minute, then try again.";

export type LookupFailureKind = "origin_refusal" | "rate_limit" | "unavailable" | "not_found";

export type LookupFailure = {
  kind: LookupFailureKind;
  message: string;
};

export function classifyLookupHttpFailure(
  status: number,
  copy: { unavailable: string; notFound: string },
  options?: { okMissingPayload?: boolean },
): LookupFailure {
  if (status === 403) {
    return { kind: "origin_refusal", message: LOOKUP_ORIGIN_REFUSAL };
  }
  if (status === 429) {
    return { kind: "rate_limit", message: LOOKUP_RATE_LIMIT };
  }
  if (status >= 500 || options?.okMissingPayload) {
    return { kind: "unavailable", message: copy.unavailable };
  }
  return { kind: "not_found", message: copy.notFound };
}
