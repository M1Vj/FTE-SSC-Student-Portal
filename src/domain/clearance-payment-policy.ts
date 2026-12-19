export type ClearancePaymentPolicy = {
  activeApprovalCurrent?: boolean | null;
  mode: "legacy" | "all_payables";
  revision: number | null;
  coverageComplete: boolean;
  approvalSupported: boolean;
  sourceCount: number;
  blockerCount: number;
  blockers: { payableId: string | null; reason: string }[];
  sourceDigest: string | null;
};
export function readClearancePaymentPolicy(value: unknown): ClearancePaymentPolicy {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Payment policy unavailable.");
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v)
      .filter((key) => key !== "activeApprovalCurrent")
      .sort()
      .join() !==
      "approvalSupported,blockerCount,blockers,coverageComplete,mode,revision,sourceCount,sourceDigest" ||
    (Object.hasOwn(v, "activeApprovalCurrent") &&
      v.activeApprovalCurrent !== null &&
      typeof v.activeApprovalCurrent !== "boolean") ||
    !["legacy", "all_payables"].includes(String(v.mode)) ||
    typeof v.coverageComplete !== "boolean" ||
    typeof v.approvalSupported !== "boolean" ||
    !Number.isSafeInteger(v.sourceCount) ||
    (v.sourceCount as number) < 0 ||
    !Number.isSafeInteger(v.blockerCount) ||
    (v.blockerCount as number) < 0 ||
    !Array.isArray(v.blockers) ||
    v.blockers.length > 100 ||
    v.blockers.length > (v.blockerCount as number) ||
    (v.mode === "legacy"
      ? v.revision !== null || v.sourceDigest !== null
      : !Number.isSafeInteger(v.revision) ||
        (v.revision as number) < 1 ||
        (v.sourceDigest !== null &&
          (typeof v.sourceDigest !== "string" || !/^[a-f0-9]{64}$/.test(v.sourceDigest))))
  )
    throw Error("Payment policy unavailable.");
  for (const blocker of v.blockers) {
    if (
      !blocker ||
      typeof blocker !== "object" ||
      Array.isArray(blocker) ||
      Object.keys(blocker).sort().join() !== "payableId,reason" ||
      (blocker.payableId !== null &&
        (typeof blocker.payableId !== "string" || !/^[a-f0-9-]{36}$/.test(blocker.payableId))) ||
      ![
        "unclassified",
        "invalid_source",
        "unsupported_pricing",
        "invalid_amount",
        "catalog_too_large",
      ].includes(blocker.reason)
    )
      throw Error("Payment policy unavailable.");
  }
  return structuredClone(value) as ClearancePaymentPolicy;
}
