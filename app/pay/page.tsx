import Link from "next/link";
import { isOpen } from "@/domain/payments";
import { payablePrice } from "@/components/payments/format";
import { listPayables } from "@/server/payments/store";
import { reportPayablesReadFailure } from "@/server/payments/read-diagnostics";

export default async function PaymentsPage() {
  let payables;
  try {
    payables = (await listPayables()).filter((p) => isOpen(p));
  } catch (error) {
    reportPayablesReadFailure(error);
    return (
      <section className="pay-panel">
        <h1>Couldn’t load open collections</h1>
        <p>If you need to start a new payment, try again later or contact the council.</p>
        <Link className="pay-task-link" href="/pay/status" prefetch={false}>
          Already submitted? Check payment status
        </Link>
      </section>
    );
  }
  return (
    <>
      <div className="pay-intro event-index-heading">
        <p className="pay-eyebrow">Student council collections</p>
        <h1>Council payments</h1>
        <p>
          Choose a payable, follow its payment instructions, then send your receipt for
          verification.
        </p>
        <Link className="pay-task-link" href="/pay/status">
          Already submitted? Check your status →
        </Link>
      </div>
      <div className="pay-cards">
        {payables.map((p) => (
          <Link
            className="pay-panel pay-card"
            href={`/pay/${p.slug}`}
            aria-labelledby={`pay-card-${p.id}`}
            key={p.id}
          >
            {p.coverUrl && (
              <div
                className="pay-cover"
                style={{ backgroundImage: `url(${JSON.stringify(p.coverUrl)})` }}
              />
            )}
            <span className="pay-eyebrow">{p.category}</span>
            <h2 id={`pay-card-${p.id}`}>{p.title}</h2>
            <p>{p.description}</p>
            <strong>{payablePrice(p)}</strong>
          </Link>
        ))}
      </div>
      {!payables.length && (
        <section className="pay-panel">
          <h2>No open payables</h2>
          <p>There are no collections accepting submissions right now.</p>
        </section>
      )}
    </>
  );
}
