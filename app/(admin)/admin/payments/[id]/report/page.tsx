import { notFound, redirect } from "next/navigation";
import { requireAdminSection } from "@/server/admin/permissions";
export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminSection("payments");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  redirect(`/admin/payments/${id}?tab=report`);
}
