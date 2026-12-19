/** Explicit administrative cancellation is distinct from a clearance decision. */
export type PendingClearanceResolution =
  | { caseId: string; status: "clear"; observedVersion: number }
  | {
      caseId: string;
      status: "pending";
      requestId: string;
      expectedVersion: number;
      observedVersion: number;
      createdAt: string;
    };

export type CancelPendingClearanceRequest = {
  caseId: string;
  requestId: string;
  expectedVersion: number;
  reason: string;
  confirmed: true;
};

export type CancelPendingClearanceResult = {
  caseId: string;
  requestId: string;
  status: "cancelled" | "committed";
  observedVersion: number;
  reloadRequired: true;
  automaticRetryAllowed: false;
};
