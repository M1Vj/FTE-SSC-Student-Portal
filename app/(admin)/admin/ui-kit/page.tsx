import { notFound } from "next/navigation";
import { StudentRosterSection } from "@/components/admin/settings/student-roster-section";
import { KitShowcase } from "@/components/admin/ui/kit-showcase";
import { isCorrectionsE2ESandbox } from "@/server/admin/e2e-test-mode";
import { requireAdminSection } from "@/server/admin/permissions";

export default async function AdminUIKitPage({
  searchParams,
}: {
  searchParams?: Promise<{ rosterHarness?: string }>;
} = {}) {
  await requireAdminSection("dashboard");
  if (process.env.NODE_ENV === "production") notFound();

  if (isCorrectionsE2ESandbox() && (await searchParams)?.rosterHarness === "1") {
    return (
      <div className="admin-kit-route">
        <StudentRosterSection connected operatorAuthorized canAccessSettings />
      </div>
    );
  }

  return (
    <div className="admin-kit-route">
      <KitShowcase />
    </div>
  );
}
