import { PaymentError } from "@/domain/payments";
import { paymentReceipt } from "@/domain/payments-up1";
import {
  checkPublicRequest,
  paymentFailure,
  paymentJson,
  PAYMENT_HEADERS,
} from "@/server/payments/http";
import { lookupSubmission, getPayable } from "@/server/payments/store";
export async function POST(request: Request) {
  try {
    await checkPublicRequest(request, "lookup");
    const v = await paymentJson(request, 2048);
    if (
      typeof v.reference !== "string" ||
      v.reference.length > 64 ||
      typeof v.studentId !== "string" ||
      v.studentId.length > 40 ||
      v.website
    )
      throw new PaymentError("Submission not found.", 404);
    const s = await lookupSubmission(v.reference, v.studentId);
    if (!s) throw new PaymentError("Submission not found.", 404);
    return Response.json(
      { receipt: paymentReceipt(s, await getPayable(s.payableId)) },
      { headers: PAYMENT_HEADERS },
    );
  } catch (error) {
    return paymentFailure(error);
  }
}
