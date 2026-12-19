import "server-only";

import { adminReader } from "@/server/admin/reader";
import { getDataMode } from "@/server/admin/data-mode";
import { getSiteSettings } from "@/domain/supabase-board-repository";

export async function getRenderedSiteSettings() {
  if (process.env.NODE_ENV === "development" && getDataMode() === "sandbox") {
    return adminReader.getSiteSettings();
  }
  return getSiteSettings();
}
