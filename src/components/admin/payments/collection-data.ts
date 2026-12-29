"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { readPaymentJson } from "@/components/payments/read-payment-json";
import { postPayment, UnconfirmedPayment } from "./api";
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
  remittanceScope?: string;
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

export function useCollection(payableId: string, refresh = 0) {
  const [data, setData] = useState<CollectionData | null>(null),
    [error, setError] = useState(false),
    [loading, setLoading] = useState(false);
  const latest = useRef<AbortController | null>(null);
  const minimum = useRef({ payableId, version: 1 });
  const load = useCallback(
    async (version = 1) => {
      latest.current?.abort();
      const request = new AbortController();
      latest.current = request;
      if (minimum.current.payableId !== payableId) minimum.current = { payableId, version };
      minimum.current.version = Math.max(version, minimum.current.version);
      setLoading(true);
      try {
        const value = await readPaymentJson(collectionEndpoint(payableId), request);
        if (latest.current !== request) return null;
        if (
          value?.payable?.id !== payableId ||
          !Number.isSafeInteger(value.version) ||
          value.version < minimum.current.version ||
          ![
            value.roster,
            value.remittances,
            value.remittanceCorrections,
            value.audit,
            value.report?.groups,
            value.report?.students,
          ].every(Array.isArray) ||
          ![
            value.verifiedCents,
            value.remittedCents,
            value.varianceCents,
            value.pendingCount,
          ].every(Number.isSafeInteger) ||
          value.verifiedCents < 0 ||
          value.remittedCents < 0 ||
          value.pendingCount < 0 ||
          value.varianceCents !== value.verifiedCents - value.remittedCents
        )
          throw new Error("Invalid collection snapshot");
        minimum.current.version = value.version;
        setData(value);
        setError(false);
        return value as CollectionData;
      } catch {
        if (latest.current === request) setError(true);
        return null;
      } finally {
        if (latest.current === request) setLoading(false);
      }
    },
    [payableId],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refresh the client-side report after payment changes
    void load();
    return () => {
      latest.current?.abort();
      latest.current = null;
    };
  }, [load, refresh]);
  return { data: data?.payable.id === payableId ? data : null, error, loading, reload: load };
}

export async function collectionAction(
  payableId: string,
  version: number,
  action: "roster" | "remittance" | "correct_remittance" | "close",
  body: Record<string, unknown>,
) {
  const value = await postPayment("/api/admin/payments/upgrade", {
    ...body,
    // Older servers must reject this request instead of silently ignoring the review.
    action:
      action === "close"
        ? "close_checked"
        : action === "remittance" && "remittanceKey" in body
          ? "remittance_checked"
          : action,
    payableId,
    version,
  });
  const records = value.records;
  if (
    value.payable?.id !== payableId ||
    records?.version !== version + 1 ||
    !Array.isArray(records.audit) ||
    records.audit.at(-1)?.action !== action
  )
    throw new UnconfirmedPayment();
  if (action === "correct_remittance") {
    const requested = body.correction as RemittanceCorrection;
    const saved =
      Array.isArray(records.remittanceCorrections) && records.remittanceCorrections.at(-1);
    if (
      !saved ||
      saved.correctsId !== requested.correctsId ||
      saved.amountCents !== requested.amountCents ||
      saved.notes !== requested.notes ||
      saved.reason !== requested.reason
    )
      throw new UnconfirmedPayment();
  } else if (action === "remittance") {
    const requested = body.remittance as Remittance;
    const saved = Array.isArray(records.remittances) && records.remittances.at(-1);
    if (
      !saved?.id ||
      ("remittanceKey" in body && saved.id !== body.remittanceKey) ||
      saved.amountCents !== requested.amountCents ||
      saved.from !== requested.from ||
      saved.to !== requested.to ||
      Date.parse(saved.at) !== Date.parse(requested.at) ||
      saved.notes !== requested.notes
    )
      throw new UnconfirmedPayment();
  } else if (action === "close") {
    const event = records.audit.at(-1);
    const { expectedPayableVersion, expectedVerifiedCents, expectedRemittedCents } = body;
    if (
      !value.payable.closedOutAt ||
      value.payable.status !== "closed" ||
      typeof expectedPayableVersion !== "number" ||
      value.payable.version !== expectedPayableVersion + 1 ||
      typeof expectedVerifiedCents !== "number" ||
      typeof expectedRemittedCents !== "number" ||
      event.verifiedCents !== expectedVerifiedCents ||
      event.remittedCents !== expectedRemittedCents ||
      event.varianceCents !== expectedVerifiedCents - expectedRemittedCents ||
      event.reason !== body.reason
    )
      throw new UnconfirmedPayment();
  } else if (
    !Array.isArray(records.roster) ||
    (Array.isArray(body.roster)
      ? records.roster.length !== body.roster.length
      : !records.roster.length)
  ) {
    throw new UnconfirmedPayment();
  }
  return value;
}
