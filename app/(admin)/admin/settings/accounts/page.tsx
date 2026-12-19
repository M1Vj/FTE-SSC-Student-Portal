import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/server/admin/permissions";

export default async function AdminAccountsPage() {
  await requireSuperAdmin();
  redirect("/admin/settings?tab=accounts");
}
