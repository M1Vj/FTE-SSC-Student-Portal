let pesos: Intl.NumberFormat | undefined;

export function formatMoney(cents: number): string {
  pesos ??= new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return pesos.format(cents / 100);
}
