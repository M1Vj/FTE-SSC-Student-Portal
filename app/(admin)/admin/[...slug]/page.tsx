import { notFound } from "next/navigation";
import { getAdminAccess } from "@/server/admin/permissions";

/** Keep unmatched admin URLs inside the authenticated admin recovery boundary. */
export default async function UnknownAdminPage() {
  await getAdminAccess();
  notFound();
}
