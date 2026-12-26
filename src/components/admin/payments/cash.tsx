"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  canonicalTransactionReference,
  money,
  type Payable,
  type PaymentSubmission,
} from "@/domain/payments";
import { Button, Dialog } from "@/components/admin/ui";
import { PaymentForm } from "@/components/payments/payment-form";
import { ClassCash } from "./class-cash";
import {
  matchesCashReceipt,
  type CashObserver,
  paymentRead,
  UnconfirmedPayment,
  type CashOrder,
} from "./api";

type Attempt = {
  order: CashOrder;
  state: "pending" | "unconfirmed" | "checking" | "missing" | "conflict";
  resolveRow?: (reference?: string) => boolean;
};

function receipt(order: CashOrder) {
  return `${order.transactionReference.trim()} · ${order.identity.studentId.trim()} · ${money(order.paidCents)}`;
}

export function Cash({ payable, onRecorded }: { payable: Payable; onRecorded: () => void }) {
  const [showForm, setOpen] = useState(false);
  const open = showForm && !payable.closedOutAt;
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [notice, setNotice] = useState("");
  const active = useRef(false);
  // Keep only a flag for this collection in this tab. Never persist the
  // student, amount, OR, class list or payment response on an officer device.
  const checkKey = "fte:cash-pending:" + payable.id;
  const [review, setReview] = useState<"loading" | "check" | "clear" | "unavailable">("loading");
  useEffect(() => {
    active.current = true;
    // Wait for hydration before reading tab-specific state. Entry stays
    // disabled until this check completes, including on a restored page.
    const checkPrevious = () => {
      if (!active.current) return;
      try {
        setReview(window.sessionStorage.getItem(checkKey) ? "check" : "clear");
      } catch {
        setReview("unavailable");
      }
    };
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) checkPrevious();
    };
    queueMicrotask(checkPrevious);
    window.addEventListener("pageshow", onShow);
    return () => {
      active.current = false;
      window.removeEventListener("pageshow", onShow);
    };
  }, [checkKey]);
  const markPending = useCallback(
    (pending: boolean) => {
      if (!active.current) return;
      try {
        if (pending) window.sessionStorage.setItem(checkKey, "1");
        else {
          window.sessionStorage.removeItem(checkKey);
          setReview("clear");
        }
      } catch {
        setReview("unavailable");
      }
    },
    [checkKey],
  );
  const blocked = !!attempt || review === "loading" || review === "check";

  const confirmed = useCallback(
    (order: CashOrder, reference: string) => {
      if (!active.current) return;
      markPending(false);
      setAttempt(null);
      setNotice(
        `Cash payment recorded as Verified. ${receipt(order)}. Council reference code: ${reference}. Write this PAY code on the payer's receipt.`,
      );
      onRecorded();
    },
    [markPending, onRecorded],
  );

  // Escape dismisses the form, never the outstanding receipt. Both cash
  // entry points stay locked until this exact write has been accounted for.
  const trackCash: CashObserver = (order, result) => {
    markPending(true);
    setAttempt({ order, state: "pending" });
    void result.then(
      ({ submission }) => {
        setOpen(false);
        confirmed(order, submission.reference);
      },
      (error) => {
        if (!active.current) return;
        if (error instanceof UnconfirmedPayment) {
          setOpen(false);
          setAttempt({ order, state: "unconfirmed" });
        } else {
          setAttempt(null);
          markPending(false);
          setNotice(`Cash payment rejected. ${receipt(order)}. ${error.message}`);
        }
      },
    );
  };

  async function checkReceipt() {
    if (!attempt || attempt.state === "pending" || attempt.state === "checking") return;
    const { order } = attempt;
    setAttempt({ ...attempt, state: "checking" });
    try {
      const { submissions, total }: { submissions: PaymentSubmission[]; total: number } =
        await paymentRead(
          new URLSearchParams({
            payableId: order.payableId,
            query: order.transactionReference.trim(),
          }),
        );
      // Search is fuzzy and paginated. Never infer absence or uniqueness
      // from a partial page, or accept another payer's matching substring.
      const original = canonicalTransactionReference(order.transactionReference);
      const exact = submissions.filter((s) => s.transactionReference === original);
      if (total === 0 && !submissions.length) {
        setAttempt({ ...attempt, state: "missing" });
      } else if (
        total === submissions.length &&
        exact.length === 1 &&
        matchesCashReceipt(order.payableId, order, exact[0]) &&
        (!attempt.resolveRow || attempt.resolveRow(exact[0].reference))
      ) {
        confirmed(order, exact[0].reference);
      } else {
        setAttempt({ ...attempt, state: "conflict" });
      }
    } catch {
      setAttempt({ ...attempt, state: "unconfirmed" });
    }
  }

  return (
    <>
      {!payable.closedOutAt && (
        <>
          <Button
            disabled={blocked}
            onClick={() => {
              setNotice("");
              setOpen(true);
            }}
          >
            Record cash
          </Button>
          <ClassCash
            payable={payable}
            onRecorded={onRecorded}
            disabled={blocked}
            onReceiptPending={markPending}
            onUnconfirmed={(order, resolveRow) => {
              setNotice("");
              setAttempt({ order, state: "unconfirmed", resolveRow });
            }}
          />
        </>
      )}
      {review === "check" && !attempt && (
        <div role="alert" className="pay-admin-note">
          <p>
            Check the last cash receipt before recording more. This tab closed or changed pages
            before showing the result. Search Submissions by the original OR and confirm the payer
            and amount with the treasurer. For a class list, check every receipt before continuing.
          </p>
          <Button
            onClick={() => {
              setReview("clear");
              markPending(false);
            }}
          >
            I checked the original receipt with the treasurer
          </Button>
        </div>
      )}
      {review === "unavailable" && (
        <p role="status">
          This tab cannot save a reminder. Keep the receipt and check Submissions if you leave
          before the PAY code appears.
        </p>
      )}
      {notice && !open && <p role="status">{notice}</p>}
      {attempt &&
        !open &&
        (attempt.state === "pending" ? (
          <p role="status">Recording cash for {receipt(attempt.order)}. Wait for confirmation.</p>
        ) : (
          <div role="alert" className="pay-admin-note">
            <p>
              Cash payment unconfirmed. {receipt(attempt.order)}. Do not record it again. Check the
              original OR in Submissions.
            </p>
            {attempt.state === "conflict" && (
              <p>Could not identify one matching payment. Review the records with the treasurer.</p>
            )}
            <Button loading={attempt.state === "checking"} onClick={checkReceipt}>
              Check receipt
            </Button>
            {attempt.state === "missing" && (
              <>
                <p>
                  No matching record found. Confirm with the treasurer that this receipt was not
                  recorded before retrying.
                </p>
                <Button
                  onClick={() => {
                    attempt.resolveRow?.();
                    markPending(false);
                    setAttempt(null);
                  }}
                >
                  I confirmed this receipt was not recorded
                </Button>
              </>
            )}
          </div>
        ))}
      <Dialog open={open} onOpenChange={setOpen} title="Record cash payment" size="lg">
        {open && <PaymentForm payable={payable} cash onCashRequest={trackCash} />}
      </Dialog>
    </>
  );
}
