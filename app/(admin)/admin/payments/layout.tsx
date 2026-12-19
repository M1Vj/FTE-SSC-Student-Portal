import type { ReactNode } from "react";
import { requireAdminSection } from "@/server/admin/permissions";
import "../../../../styles/admin-payments.css";
export default async function PaymentsAdminLayout({ children }: { children: ReactNode }) {
  await requireAdminSection("payments");
  return children;
}
