import { demand, PaymentError } from "@/domain/payments";
import {
  paymentReceipt,
  sectionReportCsv,
  sectionReportMetadata,
  PAYMENTS_SEPARATION_NOTE,
} from "@/domain/payments-up1";
import type { ReportFilter } from "@/domain/payments-up1";
import { paymentAdmin, paymentFailure, paymentJson, PAYMENT_HEADERS } from "@/server/payments/http";
import { revalidateAfterPaymentChange } from "@/server/admin/revalidate";
import { getSubmission, getPayable, paymentBackend } from "@/server/payments/store";
import {
  collectionReport,
  remittanceScope,
  changeCollection,
  readDelivery,
  upgradeSandbox,
  type ExpectedDeliverySnapshot,
} from "@/server/payments/upgrade-store";
import { deliverReceipt, smtpSetup } from "@/server/payments/email";

function id(value: unknown): string {
  demand(
    typeof value === "string" && /^[0-9a-f-]{36}$/.test(value),
    "Choose a valid payment record.",
  );
  return value;
}
function reportFilter(params: URLSearchParams): ReportFilter {
  const filter: ReportFilter = {};
  for (const key of ["query", "program", "year", "group"] as const) {
    const value = params.get(key) ?? "";
    demand(value.length <= 200, "Choose a valid report filter.");
    if (value) filter[key] = value;
  }
  return filter;
}
export async function GET(request: Request) {
  try {
    const actor = await paymentAdmin(request);
    const url = new URL(request.url);
    if (url.searchParams.has("submissionId")) {
      const s = await getSubmission(id(url.searchParams.get("submissionId")));
      if (!s) throw new PaymentError("Submission not found.", 404);
      return Response.json(
        {
          receipt: paymentReceipt(s, await getPayable(s.payableId)),
          delivery: await readDelivery(s.id),
          emailSetup: await smtpSetup(),
        },
        { headers: PAYMENT_HEADERS },
      );
    }
    const data = await collectionReport(id(url.searchParams.get("payableId")));
    const format = url.searchParams.get("export");
    if (format === "csv")
      return new Response(sectionReportCsv(data.report, reportFilter(url.searchParams)), {
        headers: {
          ...PAYMENT_HEADERS,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="council-program-report.csv"',
        },
      });
    if (format === "metadata")
      return Response.json(
        {
          payableId: data.payable.id,
          termId: data.payable.termId ?? null,
          ...sectionReportMetadata(data.report, reportFilter(url.searchParams)),
        },
        {
          headers: {
            ...PAYMENT_HEADERS,
            "Content-Disposition": 'attachment; filename="council-program-report-metadata.json"',
          },
        },
      );
    return Response.json(
      {
        ...data,
        remittanceScope: remittanceScope(actor, data.payable.id),
        separationNote: PAYMENTS_SEPARATION_NOTE,
      },
      { headers: PAYMENT_HEADERS },
    );
  } catch (error) {
    return paymentFailure(error);
  }
}
const STALE_RECEIPT_ERROR =
  "Receipt email status changed. Review the current status before sending another copy.";
const INVALID_RECEIPT_SNAPSHOT =
  "Review the current receipt email status before sending another copy.";

function parseExpectedDelivery(v: Record<string, unknown>): ExpectedDeliverySnapshot {
  const expectedStatus = v.expectedStatus;
  if (expectedStatus === "none") {
    demand(v.expectedAttempt === null && v.expectedUnconfirmed === false, INVALID_RECEIPT_SNAPSHOT);
    return {
      expectedStatus: "none",
      expectedAttempt: null,
      expectedUnconfirmed: false,
    };
  }
  if (expectedStatus === "sending" || expectedStatus === "sent" || expectedStatus === "failed") {
    demand(
      typeof v.expectedAttempt === "string" &&
        v.expectedAttempt.length > 0 &&
        v.expectedAttempt.length <= 200 &&
        typeof v.expectedUnconfirmed === "boolean",
      INVALID_RECEIPT_SNAPSHOT,
    );
    return {
      expectedStatus,
      expectedAttempt: v.expectedAttempt,
      expectedUnconfirmed: v.expectedUnconfirmed,
    };
  }
  throw new PaymentError(INVALID_RECEIPT_SNAPSHOT, 400);
}
export async function POST(request: Request) {
  try {
    const actor = await paymentAdmin(request, true);
    const v = await paymentJson(request, 2_500_000);
    if (v.action === "resend_receipt") {
      throw new PaymentError(
        "Reload this page to review the current receipt email status before sending another copy.",
        400,
      );
    }
    if (v.action === "resend_receipt_checked") {
      const submissionId = id(v.submissionId);
      const expected = parseExpectedDelivery(v);
      const result = await deliverReceipt(submissionId, true, expected);
      if (!result.claimed && result.reason === "stale") {
        return Response.json(
          {
            error: STALE_RECEIPT_ERROR,
            delivery: result.delivery,
            stale: true,
            claimed: false,
            reason: "stale",
          },
          { status: 409, headers: PAYMENT_HEADERS },
        );
      }
      if (!result.claimed && result.reason === "cooldown") {
        return Response.json(
          {
            delivery: result.delivery,
            claimed: false,
            reason: "cooldown",
          },
          { headers: PAYMENT_HEADERS },
        );
      }
      return Response.json(
        {
          delivery: (await readDelivery(submissionId)) ?? result.delivery,
          claimed: true,
        },
        { headers: PAYMENT_HEADERS },
      );
    }
    if (v.action === "sandbox_mail") {
      if (paymentBackend().mode !== "sandbox") throw new PaymentError("Action not available.", 404);
      if (v.fail !== undefined) {
        demand(typeof v.fail === "boolean", "Choose a valid failure mode.");
        upgradeSandbox().failMail = v.fail;
      }
      return Response.json({ messages: upgradeSandbox().messages }, { headers: PAYMENT_HEADERS });
    }
    demand(typeof v.action === "string", "Choose a collection action.");
    if (v.action === "close")
      throw new PaymentError("Reload this page to review the current totals before closing out.");
    const result = await changeCollection(id(v.payableId), v.action, v, actor);
    revalidateAfterPaymentChange();
    return Response.json(result, {
      headers: PAYMENT_HEADERS,
    });
  } catch (error) {
    return paymentFailure(error);
  }
}
