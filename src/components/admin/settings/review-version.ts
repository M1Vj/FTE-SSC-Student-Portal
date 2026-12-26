import { useState } from "react";

// Both stores issue timestamps. Postgres can advance within a millisecond,
// so retain the fractional digits that Date.parse drops.
export function olderVersion(candidate: string, known: string) {
  const a = Date.parse(candidate);
  const b = Date.parse(known);
  const fraction = (stamp: string) => (stamp.match(/\.(\d+)/)?.[1] ?? "").padEnd(9, "0");
  return a < b || (a === b && fraction(candidate) < fraction(known));
}

export function currentReviewVersion(candidate: string | undefined, floor: string | undefined) {
  if (!candidate?.trim()) return false;
  if (!floor) return true;
  if (Number.isFinite(Date.parse(floor)) && !Number.isFinite(Date.parse(candidate))) return false;
  return !olderVersion(candidate, floor);
}

// A late route refresh must never lower the version a review has to meet.
export function useReviewVersion(subject: string, baseline?: string, incoming?: string) {
  const [seen, setSeen] = useState({ subject, version: baseline });
  let version = seen.subject === subject ? seen.version : undefined;
  for (const stamp of [baseline, incoming]) {
    if (stamp && (!version || olderVersion(version, stamp))) version = stamp;
  }
  if (subject !== seen.subject || version !== seen.version) setSeen({ subject, version });
  return version;
}
