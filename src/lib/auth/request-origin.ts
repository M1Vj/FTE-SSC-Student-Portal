const HOST_PATTERN = /^(\[[^\]]+\]|[^:/@?#\s]+)(:\d{1,5})?$/;
const IPV6_INNER_PATTERN = /^[0-9a-fA-F:.]+$/;
const PROJECT_HOST_SUFFIX = ".localhost";

function splitHostPort(trimmed: string): { hostname: string } | null {
  if (!HOST_PATTERN.test(trimmed)) return null;
  if (trimmed.includes("@") || trimmed.includes("/") || trimmed.includes("\\")) return null;
  if (trimmed.startsWith("[")) {
    const close = trimmed.indexOf("]");
    if (close < 2) return null;
    const inner = trimmed.slice(1, close);
    // Bracketed hosts must be literal IPv6: hex/colon/dot only with a colon.
    if (!IPV6_INNER_PATTERN.test(inner) || !inner.includes(":")) return null;
    const rest = trimmed.slice(close + 1);
    if (rest !== "") {
      if (!/^:\d{1,5}$/.test(rest)) return null;
      const port = Number(rest.slice(1));
      if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    }
    return { hostname: trimmed.slice(0, close + 1).toLowerCase() };
  }
  const pivot = trimmed.lastIndexOf(":");
  if (pivot >= 0) {
    const name = trimmed.slice(0, pivot);
    const portText = trimmed.slice(pivot + 1);
    if (!name || !/^\d{1,5}$/.test(portText)) return null;
    const port = Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { hostname: name.toLowerCase() };
  }
  return { hostname: trimmed.toLowerCase() };
}

/**
 * Hostnames that must never serve the app over plain resolution: loopback,
 * wildcard/unspecified, IPv4-mapped loopback and localhost suffixes. Mirrors
 * the production policy in local-auth without importing node:crypto helpers
 * so this shared module stays client-safe.
 */
function isBlockedProductionHostname(hostname: string): boolean {
  const host = hostname.replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(PROJECT_HOST_SUFFIX)) return true;
  if (host === "0.0.0.0" || host === "127.0.0.1" || host.startsWith("127.")) return true;
  if (host === "[::]" || host === "[::1]" || host === "[::ffff:0:0]") return true;
  if (/^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host)) return true;
  return false;
}

function isDevLoopbackHostname(hostname: string): boolean {
  const host = hostname.replace(/\.$/, "");
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

/**
 * Resolves the serving origin from the validated Host header and the
 * deployment's HTTPS policy. HTTP is permitted only for
 * loopback development hosts. Forwarded-host/proto headers, foreign
 * origins, URL credentials/paths, malformed hosts, bracketed non-IP names,
 * URL-invalid ports and non-HTTPS production never resolve. Returns null
 * when the request must fail closed.
 */
export function resolveRequestOrigin(host: string | null): string | null {
  if (!host) return null;
  const trimmed = host.trim();
  if (!trimmed || trimmed.length > 253) return null;
  const parts = splitHostPort(trimmed);
  if (!parts) return null;
  const { hostname } = parts;
  if (process.env.NODE_ENV === "production") {
    if (isBlockedProductionHostname(hostname)) return null;
    const serving = `https://${trimmed}`;
    try {
      const url = new URL(serving);
      if (url.username || url.password) return null;
      if (url.host.toLowerCase() !== trimmed.toLowerCase()) return null;
      return serving;
    } catch {
      return null;
    }
  }
  if (isDevLoopbackHostname(hostname)) {
    const serving = `http://${trimmed}`;
    try {
      const url = new URL(serving);
      if (url.host.toLowerCase() !== trimmed.toLowerCase()) return null;
      return serving;
    } catch {
      return null;
    }
  }
  // Development on a non-loopback host (e.g. a hosted preview running the
  // dev server): bind to the actual host over HTTPS so any-domain serving
  // keeps working without trusting forwarded headers. Loopback-like,
  // unspecified and localhost-suffixed hosts never resolve here either.
  if (trimmed.toLowerCase().includes("localhost")) return null;
  if (isBlockedProductionHostname(hostname)) return null;
  const serving = `https://${trimmed}`;
  try {
    const url = new URL(serving);
    if (url.username || url.password) return null;
    if (url.host.toLowerCase() !== trimmed.toLowerCase()) return null;
    return serving;
  } catch {
    return null;
  }
}

/**
 * Login/mutation origin gate: Origin must exactly equal the serving origin
 * derived from Host. Schemes must match exactly; there is no HTTPS-alias
 * fallback. Foreign-origin mismatches reject.
 */
export function isAllowedRequestOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  const serving = resolveRequestOrigin(host);
  if (!serving) return false;
  if (origin !== serving) return false;
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    if (!["http:", "https:"].includes(url.protocol)) return false;
    if (process.env.NODE_ENV === "production" && url.protocol !== "https:") return false;
    return true;
  } catch {
    return false;
  }
}

/** Cookie flags for the current serving origin: host-only, strict, path /. */
export function sessionCookieFlagsForOrigin(origin: string | null): {
  name: string;
  secure: boolean;
} {
  const secure = typeof origin === "string" && origin.toLowerCase().startsWith("https://");
  return { name: secure ? "__Host-fte-local-admin" : "fte-local-admin", secure };
}
