import { Suspense } from "react";
import { ApprovalsClient } from "@/components/admin/approvals/approvals-client";
import { LoadingRegion } from "@/components/admin/ui";
import { listDeletionApprovals } from "@/server/admin/actions/deletion-approvals";
import { requireSuperAdmin } from "@/server/admin/permissions";

export const metadata = { title: "Approvals" };

async function ApprovalRequests() {
  const result = await listDeletionApprovals();
  return <ApprovalsClient initialRequests={result.ok ? result.data : null} />;
}

export default async function ApprovalsPage() {
  await requireSuperAdmin();

  return (
    <Suspense fallback={<LoadingRegion label="Loading approval requests" />}>
      <ApprovalRequests />
    </Suspense>
  );
}
