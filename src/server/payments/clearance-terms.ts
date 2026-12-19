import "server-only";
import { getAdminStore } from "../admin/get-store";
import { paymentBackend } from "./store";

export type PayableClearanceTerm = { id: string; label: string };

/** Call only behind the existing Payments authorization. The store reads exact
 * FTE-SSC terms; no current-term, date, name, or first-row inference is used. */
export async function listPayableClearanceTerms(): Promise<PayableClearanceTerm[]> {
  // Reuse Payments' production/partial-configuration gate. AdminStore alone
  // deliberately supports sandbox fallback, which must not label live sources.
  paymentBackend();
  const terms = await getAdminStore().listTerms();
  return terms.map((term) => ({
    id: term.id,
    label: `${term.semester} AY ${term.academicYear}`,
  }));
}

/** Ordinary payable editing can continue if the optional mapping picker cannot
 * load. Its selection is disabled and an existing mapping remains unchanged. */
export async function optionalPayableClearanceTerms() {
  try {
    return await listPayableClearanceTerms();
  } catch {
    return null;
  }
}
