import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { clearanceReleaseAvailable } from "@/server/clearance/installed-runtime";
import { readClearanceOfficerSession } from "@/server/clearance/runtime-guard";
import { InstalledClearancePrint } from "@/components/admin/clearance/installed-print";
import "@/../styles/clearance-print.css";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Private clearance slip",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
/** Separate route group intentionally avoids rendering the admin menu or queue. */
export default async function ClearancePrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ caseId: string }>;
  searchParams: Promise<{ afterCaseId?: string | string[] }>;
}) {
  if (!clearanceReleaseAvailable() || !(await readClearanceOfficerSession().catch(() => null)))
    notFound();
  const { caseId } = await params,
    { afterCaseId } = await searchParams;
  if (!uuid(caseId) || (afterCaseId !== undefined && !uuid(afterCaseId))) notFound();
  return (
    <InstalledClearancePrint
      key={`${caseId}:${afterCaseId ?? "first"}`}
      caseId={caseId}
      afterCaseId={afterCaseId ?? null}
    />
  );
}
