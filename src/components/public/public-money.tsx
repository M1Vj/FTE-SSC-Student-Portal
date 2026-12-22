import { publicAmount, type PublicAmount } from "@/domain/amount-masking";

/** Says what the stars mean wherever the council's amount-privacy setting masks figures. */
export function HiddenAmountNote({ className }: { className?: string }) {
  return (
    <p className={className} data-hidden-amount-note>
      A star (*) stands in for a digit that is hidden on the public site.
    </p>
  );
}

export function PublicMoney({
  amount,
  splitCents = false,
}: {
  amount: PublicAmount | number | null | undefined;
  splitCents?: boolean;
}) {
  if (amount === null || amount === undefined) return <span>Unavailable</span>;
  const value = typeof amount === "number" ? publicAmount(amount, "off") : amount;
  const [whole, fraction] = value.text.split(".");
  return (
    <>
      <span
        className={splitCents ? "funds-money" : undefined}
        style={
          splitCents ? undefined : { fontSize: "inherit", fontWeight: "inherit", color: "inherit" }
        }
        aria-hidden={value.masked || undefined}
      >
        {splitCents ? (
          <>
            {whole}
            <span className="funds-money-cents">.{fraction}</span>
          </>
        ) : (
          value.text
        )}
      </span>
      {value.masked ? <span className="sr-only">{value.accessible}</span> : null}
    </>
  );
}
