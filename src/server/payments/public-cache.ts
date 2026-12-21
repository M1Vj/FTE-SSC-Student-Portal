import "server-only";

import { cache } from "react";
import type { Payable } from "@/domain/payments";
import { cachePublicRead } from "@/server/public/cache";
import { PUBLIC_PAYABLES_TAG } from "@/server/public/cache-tags";
import { listPayables, paymentBackend } from "./store";

const cachedLivePayables = cachePublicRead(
  "public-payables-v1",
  [PUBLIC_PAYABLES_TAG],
  listPayables,
);

function isMissingVitestIncrementalCache(error: unknown): boolean {
  return (
    Boolean(process.env.VITEST) &&
    error instanceof Error &&
    error.message.startsWith("Invariant: incrementalCache missing")
  );
}

async function readPublicPayables(): Promise<Payable[]> {
  if (paymentBackend().mode === "sandbox") return listPayables();
  try {
    return await cachedLivePayables();
  } catch (error) {
    if (isMissingVitestIncrementalCache(error)) return listPayables();
    throw error;
  }
}

export const cachedPublicPayables = cache(readPublicPayables);
