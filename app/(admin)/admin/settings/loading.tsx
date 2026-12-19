"use client";

import { LoadingRegion, usePageTitle } from "@/components/admin/ui";

export default function SettingsLoading() {
  usePageTitle({ title: "Settings" });
  return <LoadingRegion label="Loading settings" />;
}
