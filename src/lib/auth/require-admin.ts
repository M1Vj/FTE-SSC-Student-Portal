import "server-only";
import { redirect } from "next/navigation";
import { resolveVerifiedPrimarySession } from "./primary-session";

export async function hasAdminSession(): Promise<boolean> {
  const resolved = await resolveVerifiedPrimarySession({ recordActivity: true });
  return resolved.status === "verified";
}

export async function requireAdmin() {
  if (await hasAdminSession()) return;
  redirect("/access");
}
