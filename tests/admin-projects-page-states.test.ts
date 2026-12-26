import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

vi.mock("server-only", () => ({}));
const reader = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getCurrentTerm: vi.fn(),
  getProject: vi.fn(),
  listOfficers: vi.fn(),
  listExpenses: vi.fn(),
  listRecordPicker: vi.fn(),
  getProjectCorrectionSettings: vi.fn(),
}));
vi.mock("@/server/admin/permissions", () => ({
  requireAdminSection: vi.fn(async () => ({ sections: ["projects"] })),
}));
vi.mock("@/server/admin/reader", () => ({ adminReader: { for: () => reader } }));

beforeEach(() => {
  vi.clearAllMocks();
  reader.listProjects.mockResolvedValue([]);
  reader.getCurrentTerm.mockResolvedValue({
    id: "term-1",
    semester: "First Semester",
    academicYear: "2026-2027",
  });
  reader.getProject.mockResolvedValue(null);
  reader.listRecordPicker.mockResolvedValue([]);
  reader.getProjectCorrectionSettings.mockResolvedValue({ allowCorrections: false });
});

it.each(["listProjects", "getCurrentTerm"] as const)(
  "returns a safe Retry state when %s fails",
  async (read) => {
    reader[read].mockRejectedValueOnce(new Error("private upstream details"));
    const { default: page } = await import("../app/(admin)/admin/projects/page");
    const result = (await page()) as ReactElement;
    expect(reader[read]).toHaveBeenCalledOnce();
    expect(typeof result.type === "function" && result.type.name).toBe("ProjectsLoadError");
    expect(JSON.stringify(result)).not.toContain("private upstream details");
  },
);

it("returns a safe editor Retry state instead of a false not-found", async () => {
  reader.listProjects.mockRejectedValueOnce(new Error("private upstream details"));
  const { default: page } = await import("../app/(admin)/admin/projects/[slug]/edit/page");
  const result = (await page({
    params: Promise.resolve({ slug: "project-basa" }),
  })) as ReactElement;
  expect(typeof result.type === "function" && result.type.name).toBe("ProjectsLoadError");
  expect(result.props).toEqual({ editor: true });
  expect(JSON.stringify(result)).not.toContain("private upstream details");
});
