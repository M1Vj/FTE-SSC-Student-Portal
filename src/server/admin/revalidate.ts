import "server-only";

import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { PUBLIC_SITE_ACTIVITY_TAG, publicTagsForAdminSection } from "@/server/public/cache-tags";

import {
  isStageTwoHardDeleteKind,
  type HardDeleteKind,
  type StageTwoHardDeleteKind,
} from "./hard-delete";
import type { AdminSection } from "./permissions";
import type { TrashKind } from "./trash-types";

export type { AdminSection } from "./permissions";

export function revalidateAfterAdminChange(
  section: AdminSection,
  context: "action" | "route" = "action",
): void {
  for (const tag of publicTagsForAdminSection(section)) {
    if (context === "action") updateTag(tag);
    else revalidateTag(tag, { expire: 0 });
  }
  if (section !== "messages" && section !== "dashboard") {
    if (context === "action") updateTag(PUBLIC_SITE_ACTIVITY_TAG);
    else revalidateTag(PUBLIC_SITE_ACTIVITY_TAG, { expire: 0 });
  }
  if (section === "dashboard") {
    revalidatePath("/admin");
    return;
  }
  revalidatePath(`/admin/${section}`);
  if (section === "projects") {
    revalidatePath("/admin/projects/[slug]/edit", "page");
  }
  revalidatePath("/admin");
  if (section !== "messages") {
    revalidatePath("/", "layout");
    revalidatePath("/sitemap.xml");
  }
}

export function revalidateStageTwoHardDelete(
  kind: StageTwoHardDeleteKind,
  context: "action" | "route" = "action",
): void {
  if (kind === "payable" || kind === "payment_submission") {
    revalidatePath("/pay", "layout");
    revalidatePath("/admin/payments", "layout");
    return;
  }
  if (context === "action") updateTag("event-attendance-public");
  else revalidateTag("event-attendance-public", { expire: 0 });
  revalidatePath("/attendance");
  revalidatePath("/attend/[code]", "page");
  revalidatePath("/attend/[code]/excuse", "page");
  revalidatePath("/attend/[code]/excuse/status", "page");
  revalidatePath("/admin/event-attendance/[code]/upgrade", "page");
  if (kind === "attendance_event") {
    revalidatePath("/admin/event-attendance/[code]/scan", "page");
    revalidatePath("/events/[slug]", "page");
    revalidatePath("/publication/[term]/events/[slug]", "page");
  }
}

const DELETE_SECTIONS: Record<HardDeleteKind, readonly AdminSection[]> = {
  event: ["events"],
  project: ["projects", "finances"],
  expense: ["finances", "projects"],
  record: ["records", "projects"],
  meeting: ["meetings", "officers"],
  officer: ["officers", "meetings", "settings"],
  message: ["messages"],
  payable: ["payments"],
  payment_submission: ["payments"],
  attendance_event: ["event-attendance", "events"],
  attendance_excuse: ["event-attendance"],
  term: [
    "settings",
    "events",
    "projects",
    "finances",
    "records",
    "meetings",
    "officers",
    "messages",
    "payments",
    "event-attendance",
  ],
};

export function revalidateAfterHardDelete(
  kind: HardDeleteKind,
  context: "action" | "route" = "action",
) {
  for (const section of DELETE_SECTIONS[kind]) revalidateAfterAdminChange(section, context);
  if (isStageTwoHardDeleteKind(kind)) revalidateStageTwoHardDelete(kind, context);
  if (kind === "term") {
    revalidateStageTwoHardDelete("payable", context);
    revalidateStageTwoHardDelete("attendance_event", context);
  }
  revalidateTrashList();
}

export function revalidateTrashList() {
  revalidatePath("/admin/trash");
}

export function revalidateAfterTrashRestore(
  kind: TrashKind,
  context: "action" | "route" = "action",
) {
  if (kind === "uploaded_document" || kind === "legacy_document") {
    revalidateAfterAdminChange("projects", context);
    revalidateAfterAdminChange("finances", context);
    revalidateAfterAdminChange(kind === "uploaded_document" ? "meetings" : "records", context);
    revalidateTrashList();
  } else {
    revalidateAfterHardDelete(kind, context);
  }
}
