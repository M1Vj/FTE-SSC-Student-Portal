import "server-only";
import { ClearanceAccessError } from "./access";
import type { ExistingClearanceSession } from "./session-rpc-binding";

export const DURABLE_CLEARANCE_SUBJECT =
  /^(primary|officer):[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const epoch = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 1;
/** Legacy env support is confined to existing nonmounted configuration adapters.
 * Mounted operator entry points additionally require a durable UUID principal. */
export function checkedConfigurationSession(
  session: ExistingClearanceSession | null,
): ExistingClearanceSession {
  if (!session || typeof session.subject !== "string" || /[\p{Cc}\p{Cf}]/u.test(session.subject))
    throw new ClearanceAccessError(401);
  const primary = session.subject.startsWith("primary:");
  if (
    primary
      ? !DURABLE_CLEARANCE_SUBJECT.test(session.subject) ||
        !epoch(session.primaryEpoch) ||
        session.officerEpoch !== undefined
      : !/^(env|officer):[^\s]{1,190}$/.test(session.subject) ||
        session.primaryEpoch !== undefined ||
        (session.subject.startsWith("officer:")
          ? !epoch(session.officerEpoch)
          : session.officerEpoch !== undefined)
  )
    throw new ClearanceAccessError(401);
  return { ...session };
}
export function checkedOperatorSession(session: ExistingClearanceSession | null) {
  const current = checkedConfigurationSession(session);
  if (!DURABLE_CLEARANCE_SUBJECT.test(current.subject)) throw new ClearanceAccessError(401);
  return current;
}
export function clearanceSessionEpoch(session: ExistingClearanceSession): number | undefined {
  const current = checkedConfigurationSession(session);
  return current.primaryEpoch ?? current.officerEpoch;
}
export function operatorSessionClaims(session: ExistingClearanceSession, termId?: string) {
  const current = checkedConfigurationSession(session);
  const currentEpoch = clearanceSessionEpoch(current);
  return {
    role: "authenticated",
    sub: current.subject,
    clearance_subject: current.subject,
    ...(termId === undefined ? {} : { clearance_term: termId }),
    ...(currentEpoch === undefined ? {} : { clearance_session_epoch: String(currentEpoch) }),
  };
}
