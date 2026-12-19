import "server-only";

type ReadFailure =
  | { reason: "config_missing" | "transport" | "malformed" | "unknown" }
  | { reason: "upstream_http"; status: number; code?: string };

// Keep diagnostic metadata separate from exceptions and never inspect their fields.
const failures = new WeakMap<object, ReadFailure>();
export function markPayablesReadFailure<T>(error: T, failure: ReadFailure): T {
  if (error !== null && typeof error === "object") failures.set(error, failure);
  return error;
}

export async function upstreamPayablesFailure(response: Response): Promise<ReadFailure> {
  const failure: ReadFailure = { reason: "upstream_http", status: response.status };
  const body = await response.json().catch(() => null);
  const code = body?.code;
  // Exact literals only: never log arbitrary upstream codes, messages, details or hints.
  if (
    typeof code === "string" &&
    [
      "42P01",
      "42703",
      "42501",
      "PGRST000",
      "PGRST001",
      "PGRST002",
      "PGRST200",
      "PGRST204",
      "PGRST205",
      "PGRST301",
      "PGRST302",
    ].includes(code)
  )
    failure.code = code;
  return failure;
}

export function reportPayablesReadFailure(error: unknown): void {
  const failure = error !== null && typeof error === "object" ? failures.get(error) : undefined;
  console.error("public_payables_read_failed", failure ?? { reason: "unknown" });
}
