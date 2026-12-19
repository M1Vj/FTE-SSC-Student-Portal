import { describe, expect, it, vi } from "vitest";
import {
  ADMIN_SECTION_HREF,
  ALL_ADMIN_SECTIONS,
  isAdminSection,
} from "@/components/admin/ui/sections";
import {
  REASON_MAX_LENGTH,
  isReasonLongEnough,
  isReasonValid,
} from "@/components/admin/ui/reason-dialog";
import { helpContent } from "@/components/admin/help/help-content";
import { tours } from "@/components/admin/help/tours";
import { getStatusTone, resolveStatus } from "@/components/admin/ui/status-registry";
import { opaqueAccountKey } from "@/components/admin/ui/admin-identity";

describe("admin sections", () => {
  it("covers every admin area with a stable href", () => {
    expect(ALL_ADMIN_SECTIONS).toHaveLength(12);
    expect(ADMIN_SECTION_HREF.clearance).toBe("/admin/clearance");
    expect(ALL_ADMIN_SECTIONS).toContain("payments");
    expect(ALL_ADMIN_SECTIONS).toContain("event-attendance");
    expect(ADMIN_SECTION_HREF.events).toBe("/admin/events");
    for (const section of ALL_ADMIN_SECTIONS) {
      expect(ADMIN_SECTION_HREF[section]).toMatch(/^\/admin/);
      expect(isAdminSection(section)).toBe(true);
    }
    expect(isAdminSection("nope")).toBe(false);
  });
});

describe("reason length", () => {
  it("counts Unicode characters consistently with audit validation", () => {
    expect(isReasonLongEnough("🌸".repeat(5))).toBe(false);
    expect(isReasonValid("🌸".repeat(10))).toBe(true);
    expect(isReasonValid("🌸".repeat(500))).toBe(true);
    expect(isReasonValid("🌸".repeat(501))).toBe(false);
  });
  it("enforces the 10-character minimum", () => {
    expect(isReasonLongEnough("short")).toBe(false);
    expect(isReasonLongEnough("123456789")).toBe(false);
    expect(isReasonLongEnough("1234567890")).toBe(true);
    expect(isReasonLongEnough("   padded reason here   ")).toBe(true);
  });

  it("caps reasons at 500 characters", () => {
    expect(REASON_MAX_LENGTH).toBe(500);
    expect(isReasonValid("1234567890")).toBe(true);
    expect(isReasonValid("x".repeat(500))).toBe(true);
    expect(isReasonValid("x".repeat(501))).toBe(false);
  });
});

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

describe("help registry", () => {
  it("seeds the shell entries", () => {
    for (const id of ["shell.term", "shell.testMode", "shell.help", "shell.collapse"]) {
      expect(helpContent[id]).toBeDefined();
    }
  });

  it("keeps every part short and plain", () => {
    for (const [id, entry] of Object.entries(helpContent)) {
      expect(entry.title.length, id).toBeGreaterThan(0);
      expect(words(entry.what), `${id}.what`).toBeLessThanOrEqual(40);
      expect(words(entry.publicSees), `${id}.publicSees`).toBeLessThanOrEqual(40);
      for (const bullet of entry.changes ?? []) {
        expect(words(bullet), `${id}.changes`).toBeLessThanOrEqual(40);
      }
    }
  });

  it("keeps every entry at most 80 words total", () => {
    for (const [id, entry] of Object.entries(helpContent)) {
      const total =
        words(entry.title) +
        words(entry.what) +
        words(entry.publicSees) +
        words(entry.example ?? "") +
        (entry.changes ?? []).reduce((sum, bullet) => sum + words(bullet), 0);
      expect(total, id).toBeLessThanOrEqual(80);
    }
  });
});

describe("tour registry", () => {
  it("defines a replayable 3-to-6-step tour per page", () => {
    for (const [page, tour] of Object.entries(tours)) {
      expect(tour, page).not.toBeNull();
      if (!tour) continue;
      expect(tour.page).toBe(page);
      expect(tour.version).toBeGreaterThanOrEqual(1);
      expect(tour.steps.length).toBeGreaterThanOrEqual(3);
      expect(tour.steps.length).toBeLessThanOrEqual(6);
      for (const step of tour.steps) {
        expect(step.target.startsWith("[data-tour="), step.title).toBe(true);
      }
      const last = tour.steps[tour.steps.length - 1];
      expect(last.body).toMatch(/any time from here/);
    }
  });
});

describe("status registry", () => {
  it("maps domain and state to one tone", () => {
    expect(getStatusTone("expense", "published")).toBe("success");
    expect(getStatusTone("expense", "voided")).toBe("danger");
    expect(getStatusTone("project-workflow", "proposed")).toBe("warning");
    expect(getStatusTone("message", "resolved")).toBe("success");
    expect(resolveStatus("record", "mystery").tone).toBe("neutral");
    expect(resolveStatus("record", "mystery").label).toBe("mystery");
  });
});

describe("account identity", () => {
  it("does not share an anonymous storage key when secure hashing is unavailable", async () => {
    vi.stubGlobal("crypto", undefined);
    try {
      expect(await opaqueAccountKey("officer:account-one")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("returns an opaque hex key from the account id", async () => {
    const key = await opaqueAccountKey("officer:account-one");
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    expect(key).not.toContain("admin");
    expect(await opaqueAccountKey("officer:account-one")).toBe(key);
    expect(await opaqueAccountKey("officer:account-two")).not.toBe(key);
    expect(await opaqueAccountKey("env:account-one")).not.toBe(key);
    expect(await opaqueAccountKey()).toBeNull();
  });
});
