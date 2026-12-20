const missing = "no safe refusal report available";
const known = new Set([
  "after-close",
  "foreign",
  "framework",
  "other",
  "attachment response",
  "unexpected response",
  "inner socket",
]);

/** Report counts and fixed labels only, never child output, URLs, headers or bodies. */
export function summarizeReplayRefusals(stdout) {
  if (typeof stdout !== "string") return missing;
  for (const line of stdout.slice(-16_384).trimEnd().split("\n").slice(-12).reverse()) {
    let report;
    try {
      report = JSON.parse(line);
    } catch {
      continue;
    }
    if (report?.passed !== false || !Array.isArray(report.refused)) continue;

    const counts = new Map();
    for (const item of report.refused) {
      const label = known.has(item)
        ? item
        : item?.attachment === true
          ? "attachment response"
          : Number.isInteger(item?.status)
            ? "unexpected response"
            : "unclassified";
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const reads = Array.from(counts, ([label, n]) => `${label}: ${n}`)
      .sort()
      .join(", ");
    const safeCount = (n) => (Number.isSafeInteger(n) && n >= 0 && n <= 10_000 ? n : "unknown");
    return `refused reads: ${reads || "0"}; background refusals: ${safeCount(report.localBackgroundRefusals)}; outside socket refusals: ${safeCount(report.refusedOuterSockets)}`;
  }
  return missing;
}
