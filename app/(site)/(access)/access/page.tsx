import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AccessEntry } from "@/components/public/access-entry";
import { AccessCompatibilityBridge } from "@/components/public/login-route-bridge";
import { readAdminAccounts } from "@/lib/auth/local-auth";
import { hasAdminSession } from "@/lib/auth/require-admin";
import { readOfficerSessionCookie, resolveOfficerSession } from "@/server/admin/admin-accounts";

export const metadata: Metadata = {
  title: "Council Access",
  description: "Council sign-in doorway for the authorized FTE-SSC administrator.",
};

export default async function AccessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  // Authenticated fast path: a signed-in admin or active officer visiting
  // /access goes straight to the dashboard instead of seeing the login form.
  // hasAdminSession and resolveOfficerSession both fail closed, and neither
  // grants on raw cookie presence. redirect() throws, so it stays outside
  // the try block; a resolution failure renders the login form.
  if (await hasAdminSession()) redirect("/admin");
  let officer: Awaited<ReturnType<typeof resolveOfficerSession>> = null;
  try {
    officer = await resolveOfficerSession(await readOfficerSessionCookie());
  } catch {
    officer = null;
  }
  if (officer) redirect("/admin");
  const emailConfigured = readAdminAccounts().some(
    (account) => typeof account.email === "string" && account.email.length > 0,
  );
  // Lane DAL2 item S1: the flag appears only when logout's durable revoke
  // failed. The default render stays pixel-identical.
  const signoutPartial = (await searchParams).signout === "partial";

  // Bounded pop-up login entry: SSR still renders the working no-JS
  // server-action form above. With JS, AccessCompatibilityBridge replaces
  // to the fixed homepage intent /?login=admin (preserving term and
  // signout=partial) and the homepage opens the single dialog.
  return (
    <div className="public-access-page">
      <AccessEntry emailConfigured={emailConfigured} signoutPartial={signoutPartial} />
      <AccessCompatibilityBridge />
    </div>
  );
}
