import { guardMutation } from "@/server/admin/guard";
import { adminErrorStatus } from "@/server/admin/result";
import { paymentAdmin, PAYMENT_HEADERS } from "@/server/payments/http";
import { PaymentError } from "@/domain/payments";
import { PublicMediaError, readPublicMedia, savePublicMedia } from "@/server/admin/public-media";

export async function POST(request: Request) {
  try {
    const section = new URL(request.url).searchParams.get("section");
    if (section !== "events" && section !== "payments")
      throw new PublicMediaError("Choose the Events or Payments image section.");
    // Authenticate, apply existing origin/section authorization and rate limits BEFORE reading bytes.
    if (section === "payments") await paymentAdmin(request, true);
    else {
      const guard = await guardMutation("admin-events");
      if (!guard.ok)
        return Response.json(
          { error: guard.error.message },
          { status: adminErrorStatus(guard.error.code), headers: PAYMENT_HEADERS },
        );
    }
    const url = await savePublicMedia(
      section,
      await readPublicMedia(request),
      request.headers.get("content-type"),
    );
    return Response.json({ url }, { status: 201, headers: PAYMENT_HEADERS });
  } catch (error) {
    const known = error instanceof PublicMediaError || error instanceof PaymentError;
    return Response.json(
      {
        error: known
          ? error.message
          : "The image could not be uploaded. Your existing image has not changed.",
      },
      { status: known ? error.status : 503, headers: PAYMENT_HEADERS },
    );
  }
}
