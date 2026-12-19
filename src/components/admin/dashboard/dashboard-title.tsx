"use client";

import { usePageTitle } from "@/components/admin/ui/page-title";

export function DashboardTitle() {
  usePageTitle({ title: "Dashboard" });
  return null;
}
