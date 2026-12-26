import Link from "next/link";
import { notFound } from "next/navigation";
import { getPayable, remainingVariantStock } from "@/server/payments/store";
import { cachedPublicPayables } from "@/server/payments/public-cache";
import { getRenderedSiteSettings } from "@/components/public/public-site-settings";
import { payableAvailability, payablePrice } from "@/components/payments/format";
import { ClosedPaymentRecovery, PaymentForm } from "@/components/payments/payment-form";

export const dynamic = "force-dynamic";

function PaymentFollowUp() {
  return (
    <p>
      Already paid? Keep your proof and contact the council before paying again.{" "}
      <Link className="pay-task-link" href="/pay/status" prefetch={false}>
        Check status with your PAY code
      </Link>
    </p>
  );
}

async function lookupPayableBySlug(slug: string) {
  const cached = (await cachedPublicPayables()).find((candidate) => candidate.slug === slug);
  if (cached) return cached;
  return getPayable(slug, true);
}

export default async function PayablePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) notFound();
  let data;
  try {
    const [payable, settings] = await Promise.all([
      lookupPayableBySlug(slug),
      getRenderedSiteSettings(),
    ]);
    if (payable && payable.status !== "draft" && payable.status !== "archived") {
      const availability = payableAvailability(payable);
      const stock =
        availability.state === "open" ? await remainingVariantStock(payable) : undefined;
      data = {
        payable,
        availability,
        stock,
        studentPlaceholders: settings.studentDetailPlaceholders,
      };
    }
  } catch {
    return (
      <section className="pay-panel">
        <h1>Payments are unavailable</h1>
        <p>Please contact the council or try again later.</p>
        <PaymentFollowUp />
      </section>
    );
  }
  if (!data) notFound();
  const { payable: p, availability, stock, studentPlaceholders } = data;
  const open = availability.state === "open";
  const online = p.methods.some((method) => method.kind !== "cash");
  return (
    <>
      <header className="pay-intro pay-payable-header event-index-heading">
        <h1>{p.title}</h1>
        <div className="pay-payable-meta">
          <strong>{payablePrice(p)}</strong>
          <span className="pay-status-chip" data-state={availability.state}>
            {availability.label}
          </span>
        </div>
        {p.description && <p className="pay-payable-description">{p.description}</p>}
        {open && online && !p.description && (
          <p className="pay-payable-hint">
            Enter your details and submit proof of payment. If you already paid, use your existing
            receipt.
          </p>
        )}
      </header>
      {open ? (
        <>
          <PaymentForm payable={p} stock={stock} studentPlaceholders={studentPlaceholders} />
          {!online && <PaymentFollowUp />}
        </>
      ) : (
        <section className="pay-panel">
          <h2>
            {availability.state === "upcoming"
              ? "Submissions are not open yet"
              : "Submissions are closed"}
          </h2>
          {p.privacyContact && <p>For payment questions or corrections: {p.privacyContact}</p>}
          <PaymentFollowUp />
          {availability.state === "closed" && (
            <ClosedPaymentRecovery
              key={JSON.stringify([p.id, p.slug])}
              slug={p.slug}
              payableId={p.id}
              goods={p.goods}
            />
          )}
        </section>
      )}
      {(((!open || !online) && p.instructions) || p.coverUrl) && (
        <section className="pay-panel pay-collection-details" aria-label="Collection details">
          {p.coverUrl && (
            <div
              className="pay-cover"
              style={{ backgroundImage: `url(${JSON.stringify(p.coverUrl)})` }}
            />
          )}
          {(!open || !online) && p.instructions && (
            <p className="pay-instructions">{p.instructions}</p>
          )}
        </section>
      )}
    </>
  );
}
