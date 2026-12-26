import { isOpen } from "@/domain/payments";
import { PAYMENT_HEADERS } from "@/server/payments/http";
import { getPayable } from "@/server/payments/store";

// The page may have been cached or restored. Read only the selected public
// receiver from the current collection, without any draft or payer identifiers.
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const slug = query.get("slug");
  const methodId = query.get("method");
  const unavailable = (status: number) =>
    Response.json(
      { error: "Receiving account unavailable." },
      { status, headers: PAYMENT_HEADERS },
    );
  if (
    !slug ||
    !/^[a-z0-9-]{1,100}$/.test(slug) ||
    !methodId ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(methodId)
  )
    return unavailable(400);
  try {
    const payable = await getPayable(slug, true);
    if (!payable || payable.slug !== slug || !isOpen(payable)) return unavailable(404);
    const method = payable.methods.find((m) => m.id === methodId && m.kind !== "cash");
    if (!method) return unavailable(404);
    const { id, kind, label, accountName, accountNumber, instructions, qrUrl } = method;
    return Response.json(
      {
        id: payable.id,
        slug,
        version: payable.version,
        instructions: payable.instructions,
        method: { id, kind, label, accountName, accountNumber, instructions, qrUrl },
      },
      { headers: PAYMENT_HEADERS },
    );
  } catch {
    return unavailable(503);
  }
}
