import { notFound, redirect } from "next/navigation";
import { clearanceSetupScope } from "@/server/clearance/installed-runtime";
import { readClearanceOperatorSession } from "@/server/clearance/operator-session";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export default async function LegacyClearanceSetupRedirect() {
  const scope = clearanceSetupScope();
  if (!scope) notFound();
  const session = await readClearanceOperatorSession().catch(() => null);
  if (!session?.subject.startsWith("primary:")) notFound();
  redirect("/admin/clearance/setup");
}
