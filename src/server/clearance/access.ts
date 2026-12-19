import "server-only";

/** Effective permissions projected by the authoritative clearance reader. */
export type ClearanceGrant = {
  subject: string;
  termId: string;
  action:
    | "read"
    | "configure"
    | "override"
    | "revoke"
    | "sign"
    | "sign_all"
    | "verify_manual"
    | "resolve_request";
  role: string | null;
  active: boolean;
};
export type ClearanceAccess = {
  actor: string;
  canView: boolean;
  canConfigure: boolean;
  canOverride: boolean;
  canRevoke: boolean;
  canSignOff?: boolean;
  canVerifyManual: boolean;
  canResolveRequests?: boolean;
  signoffRoles: string[];
};

export class ClearanceAccessError extends Error {
  constructor(public status: 401 | 403 | 503) {
    super(
      status === 401
        ? "Sign in to access clearance."
        : status === 403
          ? "Clearance access is required."
          : "Clearance permissions are unavailable.",
    );
  }
}
const text = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= 200 &&
  v === v.trim() &&
  !/[\p{Cc}\p{Cf}]/u.test(v);
const actions = new Set([
  "read",
  "configure",
  "override",
  "revoke",
  "sign",
  "sign_all",
  "verify_manual",
  "resolve_request",
]);

/** Fail closed on malformed permission responses. */
export function resolveClearanceAccess(
  subject: string | null,
  termId: string,
  rows: unknown,
): ClearanceAccess {
  const primary =
    !!subject &&
    /^primary:[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      subject,
    );
  if (!subject || !text(subject) || (!primary && !/^(env|officer):.+/.test(subject)))
    throw new ClearanceAccessError(401);
  if (!text(termId) || !Array.isArray(rows)) throw new ClearanceAccessError(503);
  const grants: ClearanceGrant[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      !text(row.subject) ||
      !text(row.termId) ||
      !actions.has(row.action) ||
      typeof row.active !== "boolean" ||
      (row.action === "sign" ? !text(row.role) : row.role !== null)
    )
      throw new ClearanceAccessError(503);
    if (row.subject === subject && row.termId === termId && row.active) grants.push(row);
  }
  const has = (action: ClearanceGrant["action"]) => grants.some((g) => g.action === action);
  const canView = has("read");
  const derived = has("sign_all");
  const canUseExceptionalPowers = derived ? primary : !primary;
  return {
    actor: subject,
    canView,
    canConfigure: canView && has("configure"),
    canOverride: canUseExceptionalPowers && canView && has("override"),
    canRevoke: canUseExceptionalPowers && canView && has("revoke"),
    ...(canView && derived ? { canSignOff: true } : {}),
    canVerifyManual: canUseExceptionalPowers && canView && has("verify_manual"),
    ...(canView &&
    canUseExceptionalPowers &&
    (primary || subject.startsWith("officer:")) &&
    has("resolve_request")
      ? { canResolveRequests: true }
      : {}),
    signoffRoles:
      !primary && canView
        ? [...new Set(grants.filter((g) => g.action === "sign").map((g) => g.role!))].sort()
        : [],
  };
}

/** Resolve identity and grants fresh for each request; do not cache across mutations. */
export async function requireClearanceAccess(
  termId: string,
  dependencies: {
    authenticatedSubject(): Promise<string | null>;
    readGrants(subject: string, termId: string): Promise<unknown>;
  },
): Promise<ClearanceAccess> {
  const subject = await dependencies.authenticatedSubject();
  if (!subject) throw new ClearanceAccessError(401);
  let rows: unknown;
  try {
    rows = await dependencies.readGrants(subject, termId);
  } catch {
    throw new ClearanceAccessError(503);
  }
  const access = resolveClearanceAccess(subject, termId, rows);
  if (!access.canView) throw new ClearanceAccessError(403);
  return access;
}
