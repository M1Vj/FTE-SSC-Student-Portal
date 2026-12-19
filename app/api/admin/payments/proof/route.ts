import { PaymentError, PROOF_TYPES } from "@/domain/payments";
import { paymentAdmin, paymentFailure, PAYMENT_HEADERS } from "@/server/payments/http";
import { getSubmission, readProof } from "@/server/payments/store";

export async function GET(request: Request) {
  try {
    await paymentAdmin(request);
    const id = new URL(request.url).searchParams.get("id");
    if (!id || !/^[0-9a-f-]{36}$/.test(id)) throw new PaymentError("Proof not found.", 404);
    const s = await getSubmission(id);
    const proof = s?.proofPath ? await readProof(s.proofPath) : null;
    if (!proof) throw new PaymentError("Proof not found.", 404);
    const extension = Object.keys(PROOF_TYPES).find(
      (ext) => PROOF_TYPES[ext as keyof typeof PROOF_TYPES] === proof.type,
    );
    if (!extension) throw new PaymentError("Proof file type is unavailable.", 503);
    return new Response(proof.bytes as BodyInit, {
      headers: {
        ...PAYMENT_HEADERS,
        "Content-Type": proof.type,
        "Content-Disposition": `attachment; filename="payment-proof.${extension}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return paymentFailure(error);
  }
}
