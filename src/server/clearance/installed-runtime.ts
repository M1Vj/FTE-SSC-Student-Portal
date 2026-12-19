import "server-only";
import { cache } from "react";
import { createOperatorClearanceRuntime } from "./operator-runtime";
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
let operator: ReturnType<typeof createOperatorClearanceRuntime> | undefined;
let officer: ReturnType<typeof createOfficerClearanceRuntime> | undefined;
export function clearanceReleaseAvailable() {
  return scope() !== null;
}
export function operatorRuntime() {
  const s = clearanceSetupScope(),
    connectionString = process.env.CLEARANCE_OPERATOR_DATABASE_URL;
  if (!s || !connectionString) return null;
  return (operator ??= createOperatorClearanceRuntime({
    connectionString,
    ca: process.env.CLEARANCE_DATABASE_CA,
    scope: s,
  }));
}
export function officerRuntime() {
  const s = scope(),
    connectionString = process.env.CLEARANCE_OFFICER_DATABASE_URL;
  if (!s || !connectionString) return null;
  return (officer ??= createOfficerClearanceRuntime({
    connectionString,
    ca: process.env.CLEARANCE_DATABASE_CA,
    scope: s,
  }));
}

/** Reuse the officer desk's scoped grant read for navigation in this render. */
export const hasClearanceOfficerAccess = cache(async (): Promise<boolean> => {
  try {
    return (await officerRuntime()?.hasAccess()) ?? false;
  } catch {
    return false;
  }
});
