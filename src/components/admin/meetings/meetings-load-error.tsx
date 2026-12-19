"use client";

import { LoadError } from "@/components/admin/ui/states";
import { usePageTitle } from "@/components/admin/ui";

export function MeetingsLoadError() {
  usePageTitle({ title: "Meetings" });
  return <LoadError what="meetings" onRetry={() => window.location.reload()} />;
}
