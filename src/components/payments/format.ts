import { isOpen, money, type Payable } from "@/domain/payments";

const MANILA = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Manila",
});

export function formatManila(iso: string | null | undefined): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  return Number.isFinite(time) ? `${MANILA.format(time)} PHT` : "";
}

export function payablePrice(payable: Payable): string {
  if (payable.pricing === "contribution") return `From ${money(payable.minimumCents)}`;
  if (payable.pricing === "variants" && payable.variants.length) {
    const prices = payable.variants.map(({ priceCents }) => priceCents);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return min === max ? money(min) : `From ${money(min)}`;
  }
  return money(payable.priceCents);
}

export function payableAvailability(payable: Payable, now = Date.now()) {
  if (isOpen(payable, now)) {
    return {
      state: "open",
      label: payable.closesAt ? `Open until ${formatManila(payable.closesAt)}` : "Open",
    } as const;
  }
  if (
    payable.status === "open" &&
    !payable.closedOutAt &&
    Date.parse(payable.opensAt) > now &&
    (!payable.closesAt || Date.parse(payable.closesAt) > now)
  ) {
    return { state: "upcoming", label: `Opens ${formatManila(payable.opensAt)}` } as const;
  }
  return { state: "closed", label: "Closed" } as const;
}

export function maskEmail(value: string | null | undefined): string {
  const [user = "", domain = ""] = (value ?? "").split("@");
  if (!user || !domain) return "";
  return `${Array.from(user)[0]}•••@${domain}`;
}
