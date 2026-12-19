"use client";
import { useCallback, useEffect, useState } from "react";
import type { Payable } from "@/domain/payments";
import type {
  CollectionAuditEvent,
  Remittance,
  RemittanceCorrection,
  RosterStudent,
  SectionReport,
} from "@/domain/payments-up1";

export type CollectionData = {
  payable: Payable;
  version: number;
  roster: RosterStudent[];
  remittances: Remittance[];
  remittanceCorrections: RemittanceCorrection[];
  audit: CollectionAuditEvent[];
  verifiedCents: number;
  remittedCents: number;
  varianceCents: number;
  pendingCount: number;
  report: SectionReport;
};

export const collectionEndpoint = (payableId: string) =>
  `/api/admin/payments/upgrade?payableId=${encodeURIComponent(payableId)}`;

export function useCollection(payableId: string) {
  const [data, setData] = useState<CollectionData | null>(null),
    [error, setError] = useState(false);
  const load = useCallback(async () => {
    try {
      const response = await fetch(collectionEndpoint(payableId), { cache: "no-store" });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error);
      setData(value);
      setError(false);
      return value as CollectionData;
    } catch {
      setError(true);
      return null;
    }
  }, [payableId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount; state updates after the response
    void load();
  }, [load]);
  return { data, error, reload: load };
}

export async function collectionAction(
  payableId: string,
  version: number,
  action: "roster" | "remittance" | "correct_remittance" | "close",
  body: Record<string, unknown>,
) {
  const response = await fetch("/api/admin/payments/upgrade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, action, payableId, version }),
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error ?? "Couldn't save. Try again.");
  return value;
}
