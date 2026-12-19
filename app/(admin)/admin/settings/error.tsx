"use client";

import { LoadError, usePageTitle } from "@/components/admin/ui";

export default function SettingsError({ retry }: { retry: () => void }) {
  usePageTitle({ title: "Settings" });
  return <LoadError what="settings" onRetry={retry} />;
}
