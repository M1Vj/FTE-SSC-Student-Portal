"use server";

import "server-only";
import { requireSuperAdmin } from "@/server/admin/permissions";
import { adminReader } from "@/server/admin/reader";

// A route refresh has no completion value. Read the same scoped list as the
// settings page, keeping an unavailable store distinct from an empty list.
export async function readTermsForReviewAction() {
  const access = await requireSuperAdmin();
  return adminReader.for(access).listTerms();
}
