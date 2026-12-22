import Link from "next/link";
import { ActionArrow } from "@/components/public/action-arrow";
import { isOpen } from "@/domain/payments";
import { payablePrice } from "@/components/payments/format";
import { cachedPublicPayables } from "@/server/payments/public-cache";
import { reportPayablesReadFailure } from "@/server/payments/read-diagnostics";

export const revalidate = 60;

export default async function PaymentsPage() {
  let payables;
  try {
    payables = (await cachedPublicPayables()).filter((p) => isOpen(p));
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
        <h1>Council payments</h1>
        <p>Pick what you’re paying for to see how to pay and where to send your receipt.</p>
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
            <ActionArrow className="pay-card-arrow" />
          </Link>
        ))}
      </div>
      {!payables.length && (
        <section className="pay-panel">
          <h2>Nothing to pay right now</h2>
          <p>When the council opens a new collection, it will show up here.</p>
        </section>
      )}
    </>
  );
}
