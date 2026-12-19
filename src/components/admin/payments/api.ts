export async function paymentAction(value: unknown) {
  const response = await fetch("/api/admin/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  }).catch(() => {
    throw new Error("The change could not be confirmed. Check Payments before retrying.");
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      typeof payload?.error === "string" && payload.error
        ? payload.error
        : `Payments returned an unexpected response (HTTP ${response.status}). Check Payments before retrying.`,
    );
  if (payload === null)
    throw new Error("The change could not be confirmed. Check Payments before retrying.");
  return payload;
}
export async function paymentRead(query: URLSearchParams) {
  const response = await fetch(`/api/admin/payments?${query}`, { cache: "no-store" });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "Could not reload payment records.");
  return payload;
}
