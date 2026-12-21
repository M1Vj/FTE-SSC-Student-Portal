import { readBoundedJson } from "@/lib/auth/api-input";
import { PaymentError, parseSubmissionFilters, submissionsCsv } from "@/domain/payments";
import { paymentAdmin, paymentFailure, PAYMENT_HEADERS } from "@/server/payments/http";
import { revalidateAfterPaymentChange } from "@/server/admin/revalidate";
import { scheduleVerifiedReceipt } from "@/server/payments/schedule-email";
import {
  listPayables,
  listSubmissions,
  savePayable,
  submitPayment,
  updateSubmission,
  submissionPage,
  getSubmission,
  staleHolds,
  releaseStaleHolds,
  proofInventory,
  PaymentHistoryRequiredError,
} from "@/server/payments/store";

export async function GET(request: Request) {
  try {
    await paymentAdmin(request);
    const url = new URL(request.url),
      payableId = url.searchParams.get("payableId") ?? undefined;
    if (payableId && !/^[0-9a-f-]{36}$/.test(payableId)) throw new PaymentError("Invalid payable.");
    const id = url.searchParams.get("id");
    if (id) {
      if (!/^[0-9a-f-]{36}$/.test(id)) throw new PaymentError("Invalid submission.");
      const submission = await getSubmission(id);
      if (!submission) throw new PaymentError("Submission not found.", 404);
      return Response.json({ submission }, { headers: PAYMENT_HEADERS });
    }
    if (payableId && url.searchParams.has("staleDays"))
      return Response.json(
        { submissions: await staleHolds(payableId, Number(url.searchParams.get("staleDays"))) },
        { headers: PAYMENT_HEADERS },
      );
    const filters = parseSubmissionFilters(url.searchParams);
    if (url.searchParams.get("export") === "csv") {
      if (!payableId && (filters.query || filters.status || filters.fulfilment || filters.email))
        throw new PaymentError("Choose a payable to export filtered submissions.");
      return new Response(
        submissionsCsv(await listSubmissions(payableId, payableId ? filters : undefined)),
        {
          headers: {
            ...PAYMENT_HEADERS,
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="council-payments-${payableId ?? "all"}-${filters.query || filters.status || filters.fulfilment || filters.email ? "filtered" : "all"}-${new Date().toISOString().replace(/[:.]/g, "-")}.csv"`,
          },
        },
      );
    }
    const page = payableId
      ? await submissionPage(payableId, filters)
      : { submissions: [], total: 0 };
    return Response.json({ payables: await listPayables(), ...page }, { headers: PAYMENT_HEADERS });
  } catch (error) {
    return paymentFailure(error);
  }
}
export async function POST(request: Request) {
  try {
    const actor = await paymentAdmin(request, true);
    let value;
    try {
      value = await readBoundedJson(request, 65536);
    } catch {
      throw new PaymentError("Submit valid payment details.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new PaymentError("Submit valid payment details.");
    const body = value as Record<string, unknown>;
    if (body.action === "proof_inventory")
      return Response.json({ inventory: await proofInventory() }, { headers: PAYMENT_HEADERS });
    if (
      body.action === "release_stale" &&
      typeof body.payableId === "string" &&
      /^[0-9a-f-]{36}$/.test(body.payableId)
    ) {
      const released = await releaseStaleHolds(
        body.payableId,
        body.days as number,
        body.selected,
        body.reason,
        actor,
      );
      revalidateAfterPaymentChange();
      return Response.json(released, { headers: PAYMENT_HEADERS });
    }
    if (body.action === "save_payable") {
      const payable = await savePayable(body.payable, actor);
      revalidateAfterPaymentChange();
      return Response.json({ payable }, { headers: PAYMENT_HEADERS });
    }
    if (
      body.action === "cash" &&
      typeof body.payableId === "string" &&
      /^[0-9a-f-]{36}$/.test(body.payableId)
    ) {
      const submission = await submitPayment(body.payableId, body.details, "", actor);
      revalidateAfterPaymentChange();
      scheduleVerifiedReceipt(submission);
      return Response.json({ submission }, { status: 201, headers: PAYMENT_HEADERS });
    }
    if (
      body.action === "update" &&
      typeof body.id === "string" &&
      /^[0-9a-f-]{36}$/.test(body.id)
    ) {
      const submission = await updateSubmission(body.id, body.change, actor);
      revalidateAfterPaymentChange();
      if (
        body.change &&
        typeof body.change === "object" &&
        (body.change as Record<string, unknown>).action === "verified"
      )
        scheduleVerifiedReceipt(submission);
      return Response.json({ submission }, { headers: PAYMENT_HEADERS });
    }
    throw new PaymentError("Choose a valid Payments action.");
  } catch (error) {
    if (error instanceof PaymentHistoryRequiredError)
      return Response.json(
        {
          error: error.message,
          code: "invalid_input",
          fieldErrors: { historyChecked: error.message },
        },
        { status: error.status, headers: PAYMENT_HEADERS },
      );
    return paymentFailure(error);
  }
}
