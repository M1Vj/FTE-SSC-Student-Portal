"use client";

import { ClearanceRecoveryDesk, type ClearanceRecoveryDeskProps } from "./clearance-recovery-desk";

/** Inactive view composition. A future authorized host supplies serializable
 * projections and session-bound server-action/HTTP adapters, never a server
 * factory closure. Not mounted by the production route. */
export function OfficerClearanceApplication(
  props: ClearanceRecoveryDeskProps & { unavailableCaseCount?: number },
) {
  return (
    <section aria-label="Officer clearance application">
      {(props.unavailableCaseCount ?? 0) > 0 && (
        <p role="status">
          Some students could not be loaded safely. You can assist the students shown below. Reopen
          this application to check the unavailable records again; this is not the complete roster.
        </p>
      )}
      <ClearanceRecoveryDesk {...props} />
    </section>
  );
}
