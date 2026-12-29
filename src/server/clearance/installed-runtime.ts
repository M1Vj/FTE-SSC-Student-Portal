import "server-only";
import { cache } from "react";
import { ClearanceAccessError } from "./access";
import { createOperatorClearanceRuntime } from "./operator-runtime";
import { readOperatorContextOnConnection } from "./operator-context";
import { checkedOperatorSession, clearanceSessionEpoch } from "./operator-principal";
import { readOperatorSession } from "./operator-session";
import { withClearanceOperatorTransaction } from "./operator-transaction";
import { createClearancePostgresPool } from "./postgres-pool";
import { createOfficerClearanceRuntime } from "./runtime";
import type { OfficerApplicationScope } from "./officer-application";
import type { OperatorScope } from "./operator-http";

/** Setup may precede an approved revision. These identifiers are server-owned
 * draft scope, never evidence that policy, roster or signing is approved. */
export function clearanceSetupScope(): OperatorScope | null {
  if (process.env.CLEARANCE_SETUP_ENABLED !== "true") return null;
  try {
    const value = JSON.parse(process.env.CLEARANCE_SETUP_SCOPE ?? "null");
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Object.keys(value).sort().join() !== "templateId,termId,termLabel" ||
      !Object.values(value).every(
        (v) =>
          typeof v === "string" &&
          v.length > 0 &&
          v.length <= 200 &&
          v.trim() === v &&
          !/[\p{Cc}\p{Cf}]/u.test(v),
      )
    )
      return null;
    return value;
  } catch {
    return null;
  }
}
export function clearanceSetupAvailable() {
  return clearanceSetupScope() !== null;
}

/** Deployment is off by default. These server-only inputs are provisioned only
 * after explicit release and access approval. Never derive them from request data. */
function scope(): OfficerApplicationScope | null {
  if (process.env.CLEARANCE_RELEASE_ENABLED !== "true") return null;
  try {
    const value = JSON.parse(process.env.CLEARANCE_RELEASE_SCOPE ?? "null");
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      ![
        "templateId,templateLabel,templateRevision,termId,termLabel",
        "role,templateId,templateLabel,templateRevision,termId,termLabel",
        ...(value.officeSelection === true && value.role === null
          ? ["officeSelection,role,templateId,templateLabel,templateRevision,termId,termLabel"]
          : []),
      ].includes(Object.keys(value).sort().join()) ||
      ![value.templateId, value.templateLabel, value.termId, value.termLabel].every(
        (v) =>
          typeof v === "string" &&
          v.length > 0 &&
          v.length <= 200 &&
          v.trim() === v &&
          !/[\p{Cc}\p{Cf}]/u.test(v),
      ) ||
      !Number.isSafeInteger(value.templateRevision) ||
      value.templateRevision < 1 ||
      (value.role !== undefined &&
        value.role !== null &&
        (typeof value.role !== "string" ||
          value.role.length < 1 ||
          value.role.length > 200 ||
          value.role.trim() !== value.role ||
          /[\p{Cc}\p{Cf}]/u.test(value.role)))
    )
      return null;
    const { templateId, templateLabel, templateRevision, termId, termLabel } = value;
    return { templateId, templateLabel, templateRevision, termId, termLabel };
  } catch {
    return null;
  }
}
let operator:
  { key: string; runtime: ReturnType<typeof createOperatorClearanceRuntime> } | undefined;
let operatorAccessPool:
  { key: string; pool: ReturnType<typeof createClearancePostgresPool> } | undefined;
let officer: { key: string; runtime: ReturnType<typeof createOfficerClearanceRuntime> } | undefined;

function closeResource(resource: { close?: () => Promise<void> } | undefined) {
  if (typeof resource?.close !== "function") return;
  void Promise.resolve()
    .then(() => resource.close!())
    .catch(() => {});
}

export function clearanceReleaseAvailable() {
  return scope() !== null;
}

export function operatorRuntime() {
  const s = clearanceSetupScope(),
    connectionString = process.env.CLEARANCE_OPERATOR_DATABASE_URL,
    ca = process.env.CLEARANCE_DATABASE_CA;
  if (!s || !connectionString) {
    if (operator) {
      const prev = operator.runtime;
      operator = undefined;
      closeResource(prev);
    }
    if (operatorAccessPool) {
      const prev = operatorAccessPool.pool;
      operatorAccessPool = undefined;
      closeResource(prev);
    }
    return null;
  }
  const key = JSON.stringify([connectionString, ca ?? "", s]);
  if (operator?.key === key) return operator.runtime;
  const prev = operator?.runtime;
  const runtime = createOperatorClearanceRuntime({
    connectionString,
    ca,
    scope: s,
  });
  operator = { key, runtime };
  closeResource(prev);
  return runtime;
}

function getOperatorAccessPool(connectionString: string, ca: string | undefined) {
  const key = JSON.stringify([connectionString, ca ?? ""]);
  if (operatorAccessPool?.key === key) return operatorAccessPool.pool;
  const prev = operatorAccessPool?.pool;
  const pool = createClearancePostgresPool(connectionString, ca);
  operatorAccessPool = { key, pool };
  closeResource(prev);
  return pool;
}

export function officerRuntime() {
  const s = scope(),
    connectionString = process.env.CLEARANCE_OFFICER_DATABASE_URL,
    ca = process.env.CLEARANCE_DATABASE_CA;
  if (!s || !connectionString) {
    if (officer) {
      const prev = officer.runtime;
      officer = undefined;
      closeResource(prev);
    }
    return null;
  }
  const key = JSON.stringify([connectionString, ca ?? "", s]);
  if (officer?.key === key) return officer.runtime;
  const prev = officer?.runtime;
  const runtime = createOfficerClearanceRuntime({
    connectionString,
    ca,
    scope: s,
  });
  officer = { key, runtime };
  closeResource(prev);
  return runtime;
}

/** Reuse the officer desk's scoped grant read for navigation in this render. */
export const hasClearanceOfficerAccess = cache(async (): Promise<boolean> => {
  try {
    return (await officerRuntime()?.hasAccess()) ?? false;
  } catch {
    return false;
  }
});

/** Check whether the current account holds active operator setup grants for the active setup scope. */
export const hasClearanceSetupAccess = cache(async (): Promise<boolean> => {
  try {
    const s = clearanceSetupScope(),
      connectionString = process.env.CLEARANCE_OPERATOR_DATABASE_URL,
      ca = process.env.CLEARANCE_DATABASE_CA;
    if (!s || !connectionString) return false;
    const session = await readOperatorSession();
    if (!session) return false;
    const checked = checkedOperatorSession(session);
    const pinnedSubject = checked.subject;
    const pinnedEpoch = clearanceSessionEpoch(checked);
    if (pinnedEpoch === undefined) return false;
    const pinnedSessionScope = session.sessionScope;
    const pinnedReadSession = async () => {
      const current = await readOperatorSession();
      if (
        !current ||
        current.subject !== pinnedSubject ||
        current.sessionScope !== pinnedSessionScope ||
        clearanceSessionEpoch(current) !== pinnedEpoch
      )
        throw new ClearanceAccessError(401);
      return current;
    };
    const pool = getOperatorAccessPool(connectionString, ca);
    const ctx = await withClearanceOperatorTransaction(
      pool,
      pinnedReadSession,
      { actor: pinnedSubject, termId: s.termId, sessionScope: pinnedSessionScope },
      (c) => readOperatorContextOnConnection(c, pinnedSubject, s),
    );
    return (
      ctx.grants.some(
        (g) =>
          g.subject === pinnedSubject && g.active && g.termId === s.termId && g.action === "read",
      ) &&
      ctx.grants.some(
        (g) =>
          g.subject === pinnedSubject &&
          g.active &&
          g.termId === s.termId &&
          g.action === "configure",
      )
    );
  } catch {
    return false;
  }
});
