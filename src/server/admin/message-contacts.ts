import "server-only";

import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import { readFeedbackContact } from "./feedback-contacts";
import { getAdminAccess } from "./permissions";
import { isValidAdminEmail } from "@/lib/auth/local-auth";
import { getWriteCapability } from "./get-store";
import { parseId } from "./validation";

function cleanContact(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim();
  // The send path accepts only fully valid admin emails, so the reader uses
  // the same acceptance rule: a stored value the sender could never use must
  // never be displayed as the reply target either.
  if (!email || email.length > 254 || !isValidAdminEmail(email)) return null;
  return email;
}

/**
 * Returns the sender contact for exactly one message (lane DAL4).
 *
 * Sender addresses are personal data, so this reader is super-admin only,
 * matching the reply action and the messages page, which both gate the reply
 * composer on isSuperAdmin. The reader still scopes to the messages section
 * first, then requires the super-admin tier. Sandbox reads the process-local
 * contact index; live mode reads the single sender_email cell for the
 * requested id. A null result always means "no usable contact for this
 * message": the id is invalid, the caller lacks the messages section or the
 * super-admin tier, the sender stayed anonymous, the stored value fails email
 * validation, or the live lookup failed or timed out. Callers must render
 * those cases identically (no reply affordance, no error naming another
 * message), so a transient lookup failure can never leak a different
 * sender's address and never reads as an anonymous-sender decision.
 */
export async function getMessageContact(messageId: string): Promise<string | null> {
  const checked = parseId(messageId);
  if (!checked.ok) return null;
  const access = await getAdminAccess();
  if (!access || !access.sections.includes("messages") || !access.isSuperAdmin) return null;
  if (getWriteCapability().mode === "sandbox") {
    return cleanContact(readFeedbackContact(checked.value));
  }
  const supabase = getSupabaseEnv();
  const serviceRoleKey = readServiceRoleKey();
  if (!supabase || !serviceRoleKey) return null;
  try {
    const response = await fetch(
      `${supabase.url.replace(/\/+$/, "")}/rest/v1/messages?id=eq.${encodeURIComponent(checked.value)}&council_id=eq.fte-ssc&select=sender_email&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        cache: "no-store",
        // Every other service-role read in this codebase refuses redirects;
        // a contact lookup must never follow one to an attacker host.
        redirect: "error",
        // A hung lookup must not hang the page: time out fast and resolve to
        // null like every other lookup failure.
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) return null;
    const data: unknown = await response.json().catch(() => null);
    if (!Array.isArray(data) || data.length === 0) return null;
    const row = data[0] as Record<string, unknown>;
    return cleanContact(row.sender_email);
  } catch {
    return null;
  }
}
