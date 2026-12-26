import {
  PaymentError,
  validateProof,
  submissionConfirmation,
  prepareSubmission,
} from "@/domain/payments";
import {
  checkPublicRequest,
  paymentMultipart,
  PAYMENT_HEADERS,
  paymentFailure,
} from "@/server/payments/http";
import {
  findRecoverableSubmission,
  getPayable,
  saveProof,
  removeProof,
  submitPayment,
} from "@/server/payments/store";
import { logger } from "@/lib/logger";
import { compressPdfBytes } from "@/lib/files/compress-pdf";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import { validateStudentDetailsAgainstPlaceholders } from "@/domain/student-detail-placeholders";

export async function POST(request: Request) {
  let proofPath = "";
  try {
    await checkPublicRequest(request, "submit");
    const form = await paymentMultipart(request);
    const raw = form.get("details"),
      proof = form.get("proof");
    if (typeof raw !== "string" || raw.length > 32768)
      throw new PaymentError("Submit valid payment details.");
    let details;
    try {
      details = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new PaymentError("Submit valid payment details.");
    }
    if (
      !details ||
      typeof details !== "object" ||
      Array.isArray(details) ||
      typeof details.payableId !== "string" ||
      !/^[0-9a-f-]{36}$/.test(details.payableId)
    )
      throw new PaymentError("Submit valid payment details.");
    if (details.website) throw new PaymentError("Submission could not be accepted.");
    const p = await getPayable(details.payableId);
    if (!p || p.status === "draft" || p.status === "archived")
      throw new PaymentError("Payable not found.", 404, "payment_details_unavailable");
    // A retry after a lost response returns the original record instead of a
    // duplicate-reference error, so the payer gets their PAY code back.
    const identity = details.identity as Record<string, unknown> | undefined;
    if (
      typeof details.clientKey === "string" &&
      typeof identity?.studentId === "string" &&
      typeof details.transactionReference === "string"
    ) {
      const existing = await findRecoverableSubmission(
        p.id,
        details.clientKey,
        identity.studentId,
        details.transactionReference,
      );
      if (existing)
        return Response.json(
          { submission: submissionConfirmation(existing, p), recovered: true },
          { status: 200, headers: PAYMENT_HEADERS },
        );
    }
    if (details.payableVersion !== p.version)
      throw new PaymentError(
        "This payable or privacy notice changed. Reload and review it before submitting.",
        409,
        "payment_details_unavailable",
      );
    if (!(proof instanceof File))
      throw new PaymentError("Upload a PNG, JPEG, WebP or PDF payment proof.");
    // Reject cheap business errors before any storage write. The store/RPC
    // still rechecks stock, duplicates and current configuration atomically.
    const prepared = prepareSubmission(p, details, []);
    const settings = await getRenderedSiteSettings();
    const placeholderError = validateStudentDetailsAgainstPlaceholders(
      prepared.identity,
      settings.studentDetailPlaceholders,
    );
    if (placeholderError) throw new PaymentError(placeholderError.message, 400);
    const rawBytes = new Uint8Array(await proof.arrayBuffer());
    const extension = validateProof(proof.type, rawBytes);
    const bytes = proof.type === "application/pdf" ? await compressPdfBytes(rawBytes) : rawBytes;
    proofPath = await saveProof(bytes, proof.type, extension);
    const s = await submitPayment(p.id, details, proofPath);
    proofPath = "";
    return Response.json(
      { submission: submissionConfirmation(s, p) },
      { status: 201, headers: PAYMENT_HEADERS },
    );
  } catch (error) {
    // A network/5xx failure may follow a committed insert. Preserve proof in
    // that uncertain case rather than deleting evidence of an accepted claim.
    if (proofPath && error instanceof PaymentError && error.status < 500) {
      try {
        await removeProof(proofPath);
      } catch {
        logger.warn("payment_proof_cleanup_failed", { retained: true });
      }
    } else if (proofPath) logger.warn("payment_submission_completion_unknown", { retained: true });
    return paymentFailure(error);
  }
}
