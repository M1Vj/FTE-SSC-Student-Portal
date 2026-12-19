import "server-only";
import { ClearanceCommandError } from "../../domain/clearance-commands";
import { ClearanceAccessError } from "./access";
import { readClearanceCommand } from "./request";
import { recoverClearanceRequest, type ClearanceRecoveryRpc } from "./request-recovery";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};
/** Dormant POST read boundary. No route, live transport, mutation or new grants.
 * POST keeps the original command and reason out of URLs, logs and referrers. */
export async function clearanceRecoveryResponse(
  request: Request,
  caseId: string,
  dependencies: {
    authenticatedSubject(): Promise<string | null>;
    assertRecoveryRequest(): Promise<void>;
    rpc: ClearanceRecoveryRpc;
  },
): Promise<Response> {
  try {
    const actor = await dependencies.authenticatedSubject();
    if (!actor) throw new ClearanceAccessError(401);
    await dependencies.assertRecoveryRequest();
    const command = await readClearanceCommand(request);
    const result = await recoverClearanceRequest(caseId, actor, command, dependencies.rpc);
    return Response.json(result, { status: result.status === "unknown" ? 503 : 200, headers });
  } catch (error) {
    const known = error instanceof ClearanceAccessError || error instanceof ClearanceCommandError;
    return Response.json(
      { error: known ? error.message : "Clearance request status could not be confirmed." },
      { status: known ? error.status : 503, headers },
    );
  }
}
