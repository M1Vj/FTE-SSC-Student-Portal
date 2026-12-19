"use client";
import { useRouter } from "next/navigation";
import { LoadError, usePageTitle } from "@/components/admin/ui";
export function EventsLoadError() {
  usePageTitle({ title: "Events" });
  const router = useRouter();
  return <LoadError what="events" onRetry={() => router.refresh()} />;
}
