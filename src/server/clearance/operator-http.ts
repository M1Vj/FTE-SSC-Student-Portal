import "server-only";
import { createHash } from "node:crypto";
import { readBoundedJson } from "../../lib/auth/api-input";
import { ClearanceAccessError } from "./access";
import { checkedOperatorSession, clearanceSessionEpoch } from "./operator-principal";
import {
  readClearancePaymentPolicy,
  type ClearancePaymentPolicy,
} from "../../domain/clearance-payment-policy";
import {
  readClearanceSourceCatalog,
  type ClearanceSourceCatalog,
} from "../../domain/clearance-source-catalog";
import type { createConfigurationWorkflow, ConfigurationState } from "./configuration-store";
import type { createClearanceInitialization, ClearanceInitializationPlan } from "./initialization";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import type { ClearanceConfigurationDraft } from "../../domain/clearance-configuration";
import type { RosterPreviewInput } from "./roster-preview";
import type { Attestation } from "./roster-import-plan";

export type OperatorSession = ExistingClearanceSession & { sessionScope: string };
export type OperatorScope = { termId: string; templateId: string; termLabel: string };
export type OperatorRosterService = {
  preview(input: RosterPreviewInput): Promise<unknown>;
  stage(handle: string, input: RosterPreviewInput, attestations: Attestation[]): Promise<unknown>;
  inspect(handle: string): Promise<unknown>;
  confirm(
    handle: string,
    digest: string,
    confirmation: { reviewedExactIds: true; confirmedImport: true },
  ): Promise<unknown>;
};
export type OperatorRosterSummary = { revision: number; verifiedStudentCount: number };
export type OperatorConfigurationKey = { termId: string; templateId: string };
export type OperatorServices = {
  sourceCatalog(): Promise<ClearanceSourceCatalog>;
  paymentPolicy?(): Promise<ClearancePaymentPolicy | undefined>;
  rosterSummary?(): Promise<OperatorRosterSummary | undefined>;
  readBootstrap?(key: OperatorConfigurationKey): Promise<{
    configuration: ConfigurationState;
    sourceCatalog: ClearanceSourceCatalog;
    paymentPolicy?: ClearancePaymentPolicy;
    rosterSummary?: OperatorRosterSummary;
  }>;
  configuration: ReturnType<typeof createConfigurationWorkflow>;
  initialization: ReturnType<typeof createClearanceInitialization>;
};
export type OperatorBootstrap = OperatorScope & {
  sessionKey: string;
  configuration: ConfigurationState;
  sourceCatalog: ClearanceSourceCatalog;
  paymentPolicy?: ClearancePaymentPolicy;
  rosterSummary?: OperatorRosterSummary;
};
export const operatorResponseHeaders: Record<string, string> = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};
export const exactOperatorFields = (v: Record<string, unknown>, fields: readonly string[]) => {
  const keys = Object.keys(v);
  return keys.length === fields.length && fields.every((field) => Object.hasOwn(v, field));
};
export const isOperatorUuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
export const isOperatorDigest = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
export const isOperatorObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function readRosterSummary(value: unknown): { revision: number; verifiedStudentCount: number } {
  if (
    !isOperatorObject(value) ||
    !exactOperatorFields(value, ["revision", "verifiedStudentCount"]) ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 0 ||
    !Number.isSafeInteger(value.verifiedStudentCount) ||
    (value.verifiedStudentCount as number) < 0
  )
    throw new ClearanceAccessError(503);
  return {
    revision: value.revision as number,
    verifiedStudentCount: value.verifiedStudentCount as number,
  };
}
export function operatorSessionKey(session: OperatorSession, scope: OperatorScope) {
  checkedOperatorSession(session);
  if (!/^[a-f0-9]{64}$/.test(session.sessionScope)) throw new ClearanceAccessError(401);
  return createHash("sha256")
    .update(
      JSON.stringify([
        session.subject,
        clearanceSessionEpoch(session),
        session.sessionScope,
        scope.termId,
        scope.templateId,
      ]),
    )
    .digest("hex");
}
/** Real request boundary, with dependencies bound by operator-runtime. No browser authority/role accepted. */
export async function operatorHttpResponse(
  request: Request,
  scope: OperatorScope,
  deps: {
    guard(request: Request, mutation?: boolean): Promise<void>;
    readSession(): Promise<OperatorSession | null>;
    recordActivity?(session: OperatorSession): Promise<void>;
    open(session: OperatorSession): Promise<OperatorServices>;
  },
): Promise<Response> {
  const fail = (status: number) =>
    Response.json(
      {
        error:
          "Setup request could not be confirmed. Reload or check the original operation before making another change.",
      },
      { status, headers: operatorResponseHeaders },
    );
  if (request.method !== "POST") return fail(405);
  try {
    await deps.guard(request);
    const before = await deps.readSession();
    if (!before) throw new ClearanceAccessError(401);
    const sessionKey = operatorSessionKey(before, scope);
    if (
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return fail(415);
    let value: unknown;
    try {
      value = await readBoundedJson(request, 524288);
    } catch {
      return fail(400);
    }
    if (!isOperatorObject(value) || typeof value.action !== "string") return fail(400);
    const fields: Record<string, string[]> = {
      bootstrap: ["action"],
      reload: ["action", "sessionKey"],
      stage_configuration: ["action", "sessionKey", "draft", "expectedRevision"],
      approve_configuration: ["action", "sessionKey", "revision", "draftDigest", "confirmed"],
      publish_configuration: [
        "action",
        "sessionKey",
        "revision",
        "approvedDigest",
        "expectedActiveDigest",
        "confirmed",
      ],
      plan_initialization: ["action", "sessionKey"],
      initialize: [
        "action",
        "sessionKey",
        "requestId",
        "plan",
        "reviewedExactStudents",
        "initializeEmptyCases",
      ],
      recover_initialization: ["action", "sessionKey", "requestId"],
    };
    if (!Object.hasOwn(fields, value.action) || !exactOperatorFields(value, fields[value.action]))
      return fail(400);
    if (value.action !== "bootstrap" && value.sessionKey !== sessionKey) return fail(401);
    const mutations = new Set([
      "stage_configuration",
      "approve_configuration",
      "publish_configuration",
      "initialize",
    ]);
    if (mutations.has(value.action)) await deps.guard(request, true);
    // Validate before loading private context. Unknown input never widens fixed scope.
    if (
      value.action === "stage_configuration" &&
      (!isOperatorObject(value.draft) ||
        value.draft.termId !== scope.termId ||
        value.draft.templateId !== scope.templateId ||
        !Number.isSafeInteger(value.expectedRevision) ||
        (value.expectedRevision as number) < 0)
    )
      return fail(400);
    if (
      ["approve_configuration", "publish_configuration"].includes(value.action) &&
      (!Number.isSafeInteger(value.revision) ||
        (value.revision as number) < 1 ||
        value.confirmed !== true)
    )
      return fail(400);
    if (value.action === "approve_configuration" && !isOperatorDigest(value.draftDigest))
      return fail(400);
    if (
      value.action === "publish_configuration" &&
      (!isOperatorDigest(value.approvedDigest) ||
        (value.expectedActiveDigest !== null && !isOperatorDigest(value.expectedActiveDigest)))
    )
      return fail(400);
    if (
      ["initialize", "recover_initialization"].includes(value.action) &&
      !isOperatorUuid(value.requestId)
    )
      return fail(400);
    if (
      value.action === "initialize" &&
      (!isOperatorObject(value.plan) ||
        value.plan.termId !== scope.termId ||
        value.plan.templateId !== scope.templateId ||
        value.reviewedExactStudents !== true ||
        value.initializeEmptyCases !== true)
    )
      return fail(400);
    const services = await deps.open(before);
    let result: unknown;
    const key = { termId: scope.termId, templateId: scope.templateId };
    switch (value.action) {
      case "bootstrap":
      case "reload": {
        if (services.readBootstrap) {
          const boot = await services.readBootstrap(key);
          result = {
            ...scope,
            configuration: boot.configuration,
            sourceCatalog: readClearanceSourceCatalog(boot.sourceCatalog),
            ...(boot.paymentPolicy === undefined
              ? {}
              : { paymentPolicy: readClearancePaymentPolicy(boot.paymentPolicy) }),
            ...(boot.rosterSummary === undefined
              ? {}
              : { rosterSummary: readRosterSummary(boot.rosterSummary) }),
          };
        } else {
          const policy = await services.paymentPolicy?.();
          const summary = await services.rosterSummary?.();
          result = {
            ...scope,
            configuration: await services.configuration.read(key),
            sourceCatalog: readClearanceSourceCatalog(await services.sourceCatalog()),
            ...(policy === undefined ? {} : { paymentPolicy: readClearancePaymentPolicy(policy) }),
            ...(summary === undefined ? {} : { rosterSummary: readRosterSummary(summary) }),
          };
        }
        break;
      }
      case "stage_configuration":
        result = await services.configuration.stage(
          value.draft as ClearanceConfigurationDraft,
          value.expectedRevision as number,
        );
        break;
      case "approve_configuration":
        result = await services.configuration.approve({
          ...key,
          revision: value.revision as number,
          draftDigest: value.draftDigest as string,
          confirm: true,
        });
        break;
      case "publish_configuration":
        result = await services.configuration.publish({
          ...key,
          revision: value.revision as number,
          approvedDigest: value.approvedDigest as string,
          expectedActiveDigest: value.expectedActiveDigest as string | null,
          confirm: true,
        });
        break;
      case "plan_initialization":
        result = await services.initialization.plan(scope.termId, scope.templateId);
        break;
      case "initialize":
        result = await services.initialization.confirm(
          value.requestId as string,
          value.plan as ClearanceInitializationPlan,
          { reviewedExactStudents: true, initializeEmptyCases: true },
        );
        break;
      case "recover_initialization":
        result = await services.initialization.recover(
          scope.termId,
          scope.templateId,
          value.requestId as string,
        );
        break;
    }
    const after = await deps.readSession();
    if (!after || operatorSessionKey(after, scope) !== sessionKey)
      throw new ClearanceAccessError(401);
    await deps.recordActivity?.(after);
    return Response.json({ sessionKey, result }, { headers: operatorResponseHeaders });
  } catch (error) {
    return fail(error instanceof ClearanceAccessError ? error.status : 503);
  }
}
