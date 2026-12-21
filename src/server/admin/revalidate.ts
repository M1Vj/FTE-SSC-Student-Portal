import "server-only";

import * as nextCache from "next/cache";
import {
  PUBLIC_ATTENDANCE_LINKS_TAG,
  PUBLIC_PAYABLES_TAG,
  PUBLIC_SITE_ACTIVITY_TAG,
  publicTagsForAdminSection,
} from "@/server/public/cache-tags";

import {
  isStageTwoHardDeleteKind,
  type HardDeleteKind,
  type StageTwoHardDeleteKind,
} from "./hard-delete";
import type { AdminSection } from "./permissions";
import type { TrashKind } from "./trash-types";

export type { AdminSection } from "./permissions";

function isMissingVitestStaticGenerationStore(error: unknown): boolean {
  return (
    Boolean(process.env.VITEST) &&
    error instanceof Error &&
    error.message.startsWith("Invariant: static generation store missing")
  );
}

function readNextCacheFn<K extends "revalidatePath" | "revalidateTag" | "updateTag">(
  name: K,
): (typeof nextCache)[K] | undefined {
  try {
    const fn = nextCache[name];
    return typeof fn === "function" ? fn : undefined;
  } catch (error) {
    if (
      process.env.VITEST &&
      error instanceof Error &&
      error.message.includes(`No "${name}" export is defined on the "next/cache" mock`)
    ) {
      return undefined;
    }
    throw error;
  }
}

function safeRevalidatePath(originalPath: string, type?: "layout" | "page"): void {
  const fn = readNextCacheFn("revalidatePath");
  if (!fn) {
    if (process.env.VITEST) return;
    throw new Error("next/cache revalidatePath is unavailable");
  }
  try {
    if (type) fn(originalPath, type);
    else fn(originalPath);
  } catch (error) {
    if (isMissingVitestStaticGenerationStore(error)) return;
    throw error;
  }
}

function safeInvalidateTag(tag: string, context: "action" | "route"): void {
  if (context === "action") {
    const fn = readNextCacheFn("updateTag");
    if (!fn) {
      if (process.env.VITEST) return;
      throw new Error("next/cache updateTag is unavailable");
    }
    try {
      fn(tag);
    } catch (error) {
      if (isMissingVitestStaticGenerationStore(error)) return;
      throw error;
    }
    return;
  }
  const fn = readNextCacheFn("revalidateTag");
  if (!fn) {
    if (process.env.VITEST) return;
    throw new Error("next/cache revalidateTag is unavailable");
  }
  try {
    fn(tag, { expire: 0 });
  } catch (error) {
    if (isMissingVitestStaticGenerationStore(error)) return;
    throw error;
  }
}

export function revalidateAfterPaymentChange(context: "action" | "route" = "route"): void {
  safeInvalidateTag(PUBLIC_PAYABLES_TAG, context);
  safeRevalidatePath("/pay");
  safeRevalidatePath("/pay/[slug]", "page");
  safeRevalidatePath("/");
}

export function revalidateAfterAttendanceChange(context: "action" | "route" = "route"): void {
  safeInvalidateTag(PUBLIC_ATTENDANCE_LINKS_TAG, context);
  safeRevalidatePath("/attendance");
  safeRevalidatePath("/events/[slug]", "page");
  safeRevalidatePath("/publication/[term]/events/[slug]", "page");
  safeRevalidatePath("/");
}

export function revalidateAfterAdminChange(
  section: AdminSection,
  context: "action" | "route" = "action",
): void {
  for (const tag of publicTagsForAdminSection(section)) {
    safeInvalidateTag(tag, context);
  }
  if (section !== "messages" && section !== "dashboard") {
    safeInvalidateTag(PUBLIC_SITE_ACTIVITY_TAG, context);
  }
  if (section === "dashboard") {
    safeRevalidatePath("/admin");
    return;
  }
  safeRevalidatePath(`/admin/${section}`);
  if (section === "projects") {
    safeRevalidatePath("/admin/projects/[slug]/edit", "page");
  }
  safeRevalidatePath("/admin");
  if (section !== "messages") {
    safeRevalidatePath("/", "layout");
    safeRevalidatePath("/sitemap.xml");
  }
}

export function revalidateStageTwoHardDelete(
  kind: StageTwoHardDeleteKind,
  context: "action" | "route" = "action",
): void {
  if (kind === "payable" || kind === "payment_submission") {
    safeInvalidateTag(PUBLIC_PAYABLES_TAG, context);
    safeRevalidatePath("/pay", "layout");
    safeRevalidatePath("/admin/payments", "layout");
    safeRevalidatePath("/");
    return;
  }
  safeInvalidateTag(PUBLIC_ATTENDANCE_LINKS_TAG, context);
  safeRevalidatePath("/attendance");
  safeRevalidatePath("/attend/[code]", "page");
  safeRevalidatePath("/attend/[code]/excuse", "page");
  safeRevalidatePath("/attend/[code]/excuse/status", "page");
  safeRevalidatePath("/admin/event-attendance/[code]/upgrade", "page");
  if (kind === "attendance_event") {
    safeRevalidatePath("/admin/event-attendance/[code]/scan", "page");
    safeRevalidatePath("/events/[slug]", "page");
    safeRevalidatePath("/publication/[term]/events/[slug]", "page");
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
  safeRevalidatePath("/admin/trash");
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
