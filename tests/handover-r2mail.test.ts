import { expect, it, vi } from "vitest";
import {
  claimDeliveryChecked,
  finishDelivery,
  readDelivery,
  upgradeSandbox,
} from "@/server/payments/upgrade-store";

vi.mock("server-only", () => ({}));
vi.mock("@/server/payments/store", () => {
  const sandbox = {};
  return { paymentBackend: () => ({ mode: "sandbox" }), paymentSandbox: () => sandbox };
});

it("Given a stranded send, only one checked retry can claim the reviewed attempt", async () => {
  const id = "synthetic-receipt";
  const initial = {
    status: "sending" as const,
    at: new Date().toISOString(),
    attempt: "old",
    reason: "",
  };
  const expected = {
    expectedStatus: initial.status,
    expectedAttempt: initial.attempt,
    expectedUnconfirmed: false,
  };
  upgradeSandbox().deliveries.set(id, initial);
  expect(await claimDeliveryChecked(id, expected)).toMatchObject({
    claimed: false,
    reason: "cooldown",
  });
  upgradeSandbox().deliveries.set(id, {
    ...initial,
    at: new Date(Date.now() - 60_001).toISOString(),
  });
  const [winner, loser] = await Promise.all([
    claimDeliveryChecked(id, expected),
    claimDeliveryChecked(id, expected),
  ]);
  expect(winner.claimed).toBe(true);
  expect(loser).toMatchObject({ claimed: false, reason: "stale" });
  await finishDelivery(id, { ...initial, status: "sent" });
  expect(await readDelivery(id)).toEqual(winner.delivery);
});
