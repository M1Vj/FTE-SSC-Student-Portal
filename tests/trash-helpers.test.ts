import { expect, it } from "vitest";
import {
  expiryLabel,
  isRestorable,
  matchesTrashQuery,
  restoreSummary,
  trashMeta,
} from "@/components/admin/trash/trash-helpers";
import type { TrashItem } from "@/server/admin/trash-types";

const item: TrashItem = {
  id: "trash-1",
  kind: "project",
  rootId: "project-1",
  label: "Campus Garden",
  termId: "term-1",
  termLabel: "First Semester",
  actor: "Alex Reyes",
  reason: "Duplicate entry",
  deletedAt: "2026-12-03T02:30:00Z",
  expiresAt: "2026-12-10T02:30:00Z",
  status: "trashed",
  restoredAt: null,
  restoredBy: null,
  purgedAt: null,
  objectCount: 0,
  summary: {},
};

it("counts expiry in Manila calendar days, including midnight before UTC rolls over", () => {
  const now = Date.parse("2026-12-03T15:59:00Z");
  expect(expiryLabel("2026-12-10T15:59:00Z", now)).toEqual({
    text: "Deletes in 7 days",
    tone: "neutral",
  });
  expect(expiryLabel("2026-12-03T15:59:30Z", now)).toEqual({
    text: "Deletes today",
    tone: "warning",
  });
  expect(expiryLabel("2026-12-04T12:00:00Z", now)).toEqual({
    text: "Deletes tomorrow",
    tone: "warning",
  });
  expect(expiryLabel("2026-12-03T15:58:00Z", now)).toEqual({
    text: "Deleting soon",
    tone: "expired",
  });
  expect(expiryLabel("2026-12-03T16:00:00Z", now)).toEqual({
    text: "Deletes tomorrow",
    tone: "warning",
  });
});

it("describes the restored project and uses singular or plural when files were saved", () => {
  expect(restoreSummary(item)).toBe(
    "This brings back the project, with everything deleted along with it.",
  );
  expect(restoreSummary({ ...item, objectCount: 3 })).toBe(
    "This brings back the project and 3 files, with everything deleted along with it.",
  );
  expect(restoreSummary({ ...item, objectCount: 1 })).toBe(
    "This brings back the project and 1 file, with everything deleted along with it.",
  );
});

it("matches blank queries and case-insensitive partial values across searchable fields", () => {
  for (const query of ["  GARDEN  ", "DUPLICATE", "REYES", "SEMESTER", "PROJ", "   "]) {
    expect(matchesTrashQuery(item, query), query).toBe(true);
  }
  expect(matchesTrashQuery(item, "unrelated")).toBe(false);
});

it("joins the metadata with separators and omits the redundant term label for a term", () => {
  expect(trashMeta(item)).toBe(
    "Project · First Semester · Deleted by Alex Reyes · 3 Dec, 10:30 AM",
  );
  expect(trashMeta({ ...item, kind: "term" })).toBe(
    "Term · Deleted by Alex Reyes · 3 Dec, 10:30 AM",
  );
});

it("allows only unexpired trashed items to be restored", () => {
  const expires = Date.parse(item.expiresAt);
  expect(isRestorable(item, expires - 1)).toBe(true);
  expect(isRestorable(item, expires)).toBe(false);
  expect(isRestorable(item, expires + 1)).toBe(false);
  for (const status of ["restoring", "restored", "purging", "purged"] as const) {
    expect(isRestorable({ ...item, status }, expires - 1), status).toBe(false);
  }
});
