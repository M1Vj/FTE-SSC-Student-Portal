"use client";

import { useRouter } from "next/navigation";
import { LoadError, LoadingRegion, usePageTitle } from "@/components/admin/ui";

export function OfficersLoadError() {
  usePageTitle({ title: "Officers" });
  const router = useRouter();
  return <LoadError what="The officer list" onRetry={() => router.refresh()} />;
}

export function OfficersLoading() {
  usePageTitle({ title: "Officers" });
  return <LoadingRegion label="Loading officers" />;
}
