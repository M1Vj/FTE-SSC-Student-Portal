import { readBoundedJson } from "@/lib/auth/api-input";
import { PaymentError, publicSubmission } from "@/domain/payments";
import { checkPublicRequest, PAYMENT_HEADERS, paymentFailure } from "@/server/payments/http";
import { getPayable, lookupSubmission } from "@/server/payments/store";

export async function POST(request: Request) {
  try {
    await checkPublicRequest(request, "lookup");
    let value;
    try {
      value = await readBoundedJson(request, 2048);
    } catch {
      throw new PaymentError("Enter your reference code and student ID.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new PaymentError("Enter your reference code and student ID.");
    const body = value as Record<string, unknown>;
    if (
      typeof body.reference !== "string" ||
      typeof body.studentId !== "string" ||
      body.reference.length > 64 ||
      body.studentId.length > 40 ||
      body.website
    )
      throw new PaymentError("Submission not found.", 404);
    const s = await lookupSubmission(body.reference, body.studentId);
    if (!s) throw new PaymentError("Submission not found.", 404);
    return Response.json(
      { submission: publicSubmission(s, await getPayable(s.payableId)) },
      { headers: PAYMENT_HEADERS },
    );
  } catch (error) {
    return paymentFailure(error);
  }
}
