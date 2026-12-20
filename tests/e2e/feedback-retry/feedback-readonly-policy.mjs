// Pure draft for the public Documents browser check. No network calls.
export function makeDocumentsRequestPolicy({ origin, terms, publicAssets }) {
  const local = new URL(origin);
  if (
    local.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(local.hostname) ||
    !local.port ||
    local.username ||
    local.password ||
    local.href !== local.origin + "/"
  ) {
    throw new Error("Use only the fixed loopback test site.");
  }
  const knownTerms = new Set(terms);
  const assets = new Set(publicAssets);
  const validAsset = (path) =>
    assets.has(path) &&
    /^\/(?:brand|fonts|images)\/[A-Za-z0-9/_\-.]+\.(?:svg|png|webp|jpg|jpeg|woff2)$/.test(path);
  const defaultAssetQuery = (search) => search === "" || /^\?v=[0-9]{1,20}$/.test(search);

  return (method, target) => {
    if (
      !["GET", "HEAD"].includes(method) ||
      typeof target !== "string" ||
      target.length > 4096 ||
      !target.startsWith(origin + "/") ||
      // eslint-disable-next-line no-control-regex -- Reject raw control bytes before URL normalization.
      /[\\#\s\u0000-\u001f\u007f]/.test(target)
    )
      return null;
    let url;
    try {
      url = new URL(target);
    } catch {
      return null;
    }
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      target !== origin + url.pathname + url.search
    )
      return null;
    const { pathname: path, search, searchParams: params } = url;
    const keys = [...params.keys()];
    if (keys.length !== new Set(keys).size) return null;
    if (path === "/contact" || path === "/feedback") {
      if (
        !keys.every((key) => ["term", "recoveryCase", "_rsc"].includes(key)) ||
        (params.has("term") && !knownTerms.has(params.get("term"))) ||
        (params.has("recoveryCase") && params.get("recoveryCase") !== "synthetic r3") ||
        (params.has("_rsc") && !/^[a-z0-9]{1,32}$/i.test(params.get("_rsc")))
      )
        return null;
      return path + search;
    }
    if (
      validAsset(path) ||
      path === "/favicon.ico" ||
      (/^\/_next\/static\/[A-Za-z0-9_/().$@%-]+\.(?:js|css|woff2|svg|png)$/.test(path) &&
        !path.includes("..") &&
        !/%(?:2e|2f|5c|25)/i.test(path))
    ) {
      return defaultAssetQuery(search) ? path + search : null;
    }
    if (
      path === "/_next/image" &&
      keys.length === 3 &&
      keys.every((key) => ["url", "w", "q"].includes(key)) &&
      validAsset(params.get("url")) &&
      /^[1-9][0-9]{0,3}$/.test(params.get("w")) &&
      +params.get("w") <= 3840 &&
      /^(?:[1-9][0-9]?|100)$/.test(params.get("q"))
    )
      return path + search;
    return null;
  };
}

// The pinned test site puts a 21-character, local request ID in this URL.
// Check the exact string; do not normalize it or make a general tunnel.
export const isTestDevSocketPath = (value) =>
  typeof value === "string" && /^\/_next\/hmr\?id=[A-Za-z0-9_-]{21}$/.test(value);

// Only a browser image load for an approved local asset can be shown inline.
// A direct visit, a PDF, an unchecked image URL, and any other destination
// keep the normal refusal. The caller must not copy the attachment header.
export function canShowTestImageInline({
  method,
  target,
  dest,
  type,
  disposition,
  requestPolicy,
  origin,
}) {
  if (
    method !== "GET" ||
    dest !== "image" ||
    !/^image\/(?:avif|webp|jpeg|png)$/i.test(type ?? "") ||
    !/^attachment(?:;|$)/i.test(disposition ?? "")
  )
    return false;
  const checked = requestPolicy(method, target);
  return typeof checked === "string" && new URL(checked, origin).pathname === "/_next/image";
}
