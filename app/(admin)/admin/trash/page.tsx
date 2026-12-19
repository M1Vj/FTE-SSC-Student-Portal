import { Suspense } from "react";
import { TrashClient } from "@/components/admin/trash/trash-client";
import { LoadingRegion } from "@/components/admin/ui";
import { listTrash } from "@/server/admin/actions/trash";
import { requireSuperAdmin } from "@/server/admin/permissions";
import type { TrashItem } from "@/server/admin/trash-types";

export const metadata = { title: "Trash" };

async function TrashItems() {
  let items: TrashItem[] | null;
  try {
    items = await listTrash({ limit: 200 });
  } catch {
    items = null;
  }
  return <TrashClient initialItems={items} />;
}

export default async function TrashPage() {
  await requireSuperAdmin();
  return (
    <Suspense fallback={<LoadingRegion label="Loading Trash" />}>
      <TrashItems />
    </Suspense>
  );
}
