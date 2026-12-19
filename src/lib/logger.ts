/**
 * Minimal structured server logger (zero dependencies).
 *
 * - Emits one JSON line per event on `stderr` so deploys can ship logs
 *   without a logging vendor. Never throws; logging must not break requests.
 * - Values that look like secrets (long hex/base64 blobs, bearer tokens,
 *   password hashes) are redacted before emission. Env values are never logged.
 * - Level gate via `LOG_LEVEL` (`debug` < `info` < `warn` < `error`,
 *   default `info`). `debug` stays silent unless explicitly enabled.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

function activeLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.trim().toLowerCase();
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error") return raw;
  return "info";
}

const SECRET_PATTERNS = [
  /scrypt\$[^\s"']+/gi,
  /bearer\s+[A-Za-z0-9\-._~+/=]+/gi,
  /\b[a-f0-9]{32,}\b/gi,
  /\b[A-Za-z0-9+/]{40,}={0,2}\b/g,
  /\b[^\s"'<>@]+@[^\s"'<>@]+\.[^\s"'<>@]+\b/giu,
];

/** Redacts secret-looking substrings from a free-text detail string. */
export function redactDetail(detail: string): string {
  let redacted = detail;
  for (const pattern of SECRET_PATTERNS) redacted = redacted.replace(pattern, "[redacted]");
  return redacted;
}

export type LogFields = Readonly<Record<string, string | number | boolean | null | undefined>>;

function emit(level: LogLevel, event: string, fields: LogFields = {}): void {
  if (ORDER[level] < ORDER[activeLevel()]) return;
  try {
    const safeFields = Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        redactDetail(key),
        /password|secret|token|cookie|email|authorization|api.?key/i.test(key)
          ? "[redacted]"
          : typeof value === "string"
            ? redactDetail(value)
            : value,
      ]),
    );
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      service: "fte-ssc-board",
      event: redactDetail(event),
      ...safeFields,
    });
    process.stderr.write(`${line}\n`);
  } catch {
    // Logging is best-effort; never break the request path.
  }
}

export const logger = {
  debug: (event: string, fields?: LogFields) => emit("debug", event, fields),
  info: (event: string, fields?: LogFields) => emit("info", event, fields),
  warn: (event: string, fields?: LogFields) => emit("warn", event, fields),
  error: (event: string, fields?: LogFields) => emit("error", event, fields),
};
