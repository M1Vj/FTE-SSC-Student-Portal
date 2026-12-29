"use client";

import { ClearanceRecoveryDesk, type ClearanceRecoveryDeskProps } from "./clearance-recovery-desk";

/** The host supplies only authorized projections and session-bound adapters. */
export function OfficerClearanceApplication(
  props: ClearanceRecoveryDeskProps & { unavailableCaseCount?: number },
) {
  return (
    <section aria-label="Officer clearance application">
      {(props.unavailableCaseCount ?? 0) > 0 && (
        <p role="status">
          {props.unavailableCaseCount}{" "}
          {props.unavailableCaseCount === 1 ? "record is" : "records are"} unavailable on this page.
          {props.initialCases.length > 0 && " You can still review the students shown."} Reload the
          current page to check again.
        </p>
      )}
      <ClearanceRecoveryDesk {...props} />
    </section>
  );
}
