import type { Payable } from "@/domain/payments";

export function receiverReply({ id, slug, version, instructions, methods }: Payable) {
  return Response.json({ id, slug, version, instructions, method: methods[0] });
}
