import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  previewScopedRoster,
  type RosterPreviewDependencies,
  type RosterPreviewInput,
} from "../src/server/clearance/roster-preview";
const grants = ["read", "configure"].map((action) => ({
  subject: "officer:1",
  termId: "term-1",
  action,
  role: null,
  active: true,
}));
const make = (): RosterPreviewDependencies => ({
  authenticatedSubject: vi.fn(async () => "officer:1"),
  readGrants: vi.fn(async () => grants),
  readDirectory: vi.fn(async () => ({
    termId: "term-1",
    revision: "v1",
    references: [{ studentId: "S-1", name: "Synthetic One" }],
  })),
});
const input = (): RosterPreviewInput => ({
  termId: "term-1",
  rows: [
    { name: "Synthetic One" },
    { studentId: "S-2", name: "Synthetic Two" },
    { studentId: "S-2", name: "Synthetic Two" },
  ],
  resolutions: [],
});
const correction = {
  row: 1,
  action: "correct_id" as const,
  studentId: "S-1",
  reason: "Officer checked submitted ID",
  evidenceReference: "Synthetic verification record 1",
};
describe("inactive scoped roster review", () => {
  it("requires authenticated configure permission before reading directory", async () => {
    for (const value of [null, "officer:2"]) {
      const deps = make();
      deps.authenticatedSubject = async () => value;
      await expect(previewScopedRoster(input(), deps)).rejects.toMatchObject({
        status: value ? 403 : 401,
      });
      expect(deps.readDirectory).not.toHaveBeenCalled();
    }
    const deps = make();
    deps.readGrants = async () => grants.slice(0, 1);
    await expect(previewScopedRoster(input(), deps)).rejects.toMatchObject({ status: 403 });
    expect(deps.readDirectory).not.toHaveBeenCalled();
  });
  it("never resolves names alone, preserves duplicates and originals", async () => {
    const result = await previewScopedRoster(input(), make());
    expect(result.mode).toBe("preview_only");
    expect(result.unresolvedCount).toBe(3);
    expect(result.reviewed[0].problems).toContain("missing_id");
    expect(result.reviewed[1].problems).toContain("duplicate_import_id");
    expect(result.decisions).toEqual([]);
  });
  it("requires prior digest for corrections", async () => {
    await expect(
      previewScopedRoster({ ...input(), resolutions: [correction] }, make()),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("supports explicit reversible correction and exclusion without merging names", async () => {
    const deps = make();
    const original = input();
    const baseline = await previewScopedRoster(original, deps);
    const result = await previewScopedRoster(
      {
        ...original,
        expectedSourceDigest: baseline.sourceDigest,
        resolutions: [
          correction,
          {
            ...correction,
            row: 3,
            action: "exclude",
            studentId: undefined,
            reason: "Officer confirmed duplicate source row",
          },
        ],
      },
      deps,
    );
    expect(result.reviewed.map((r) => r.row)).toEqual([1, 2]);
    expect(result.candidateCount).toBe(2);
    expect(result.unresolvedCount).toBe(0);
    expect(result.excludedRows).toEqual([3]);
    expect(result.baseline).toEqual(baseline.baseline);
    expect(original.rows[0].studentId).toBeUndefined();
    expect(result.decisions[0].actor).toBe("officer:1");
    expect((await previewScopedRoster(original, deps)).unresolvedCount).toBe(3);
  });
  it("recomputes duplicates after a correction", async () => {
    const deps = make();
    const baseline = await previewScopedRoster(input(), deps);
    const result = await previewScopedRoster(
      {
        ...input(),
        expectedSourceDigest: baseline.sourceDigest,
        resolutions: [{ ...correction, studentId: "S-2" }],
      },
      deps,
    );
    expect(result.unresolvedCount).toBe(3);
    expect(result.reviewed.every((r) => r.problems.includes("duplicate_import_id"))).toBe(true);
  });
  it("never clears name conflicts or incompatible payment IDs by review", async () => {
    const deps = make();
    const baseline = await previewScopedRoster(input(), deps);
    for (const studentId of ["S/1", "ß-1"]) {
      const result = await previewScopedRoster(
        {
          ...input(),
          expectedSourceDigest: baseline.sourceDigest,
          resolutions: [{ ...correction, studentId }],
        },
        deps,
      );
      expect(result.reviewed[0].status).toBe("needs_review");
    }
    const result = await previewScopedRoster(
      {
        ...input(),
        expectedSourceDigest: baseline.sourceDigest,
        resolutions: [{ ...correction, row: 2 }],
      },
      deps,
    );
    expect(result.reviewed[1].problems).toContain("name_conflict");
  });
  it("binds digest to current source, directory contents and revision", async () => {
    const deps = make();
    const baseline = await previewScopedRoster(input(), deps);
    for (const directory of [
      { termId: "term-1", revision: "v2", references: [] },
      { termId: "term-1", revision: "v1", references: [] },
    ]) {
      deps.readDirectory = async () => directory;
      await expect(
        previewScopedRoster(
          { ...input(), expectedSourceDigest: baseline.sourceDigest, resolutions: [correction] },
          deps,
        ),
      ).rejects.toMatchObject({ status: 409 });
    }
    await expect(
      previewScopedRoster(
        {
          ...input(),
          rows: [{ name: "Changed" }],
          expectedSourceDigest: baseline.sourceDigest,
          resolutions: [correction],
        },
        make(),
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("refuses wrong term and malformed or unavailable directory", async () => {
    for (const directory of [
      { termId: "other", revision: "v1", references: [] },
      { termId: "term-1", revision: "v1", references: [{ studentId: "", name: "x" }] },
    ]) {
      const deps = make();
      deps.readDirectory = async () => directory;
      await expect(previewScopedRoster(input(), deps)).rejects.toMatchObject({ status: 503 });
    }
    const deps = make();
    deps.readDirectory = async () => {
      throw new Error("private");
    };
    await expect(previewScopedRoster(input(), deps)).rejects.toThrow("permissions are unavailable");
  });
  it("checks fresh authentication and permissions after reading", async () => {
    const deps = make();
    deps.authenticatedSubject = vi
      .fn()
      .mockResolvedValueOnce("officer:1")
      .mockResolvedValueOnce(null);
    await expect(previewScopedRoster(input(), deps)).rejects.toMatchObject({ status: 401 });
    const revoked = make();
    revoked.readGrants = vi
      .fn()
      .mockResolvedValueOnce(grants)
      .mockResolvedValueOnce(grants.slice(0, 1));
    await expect(previewScopedRoster(input(), revoked)).rejects.toMatchObject({ status: 403 });
  });
  it("rejects unsupported evidence and ambiguous repeated decisions", async () => {
    for (const resolutions of [
      [{ ...correction, reason: " " }],
      [{ ...correction, evidenceReference: "" }],
      [{ ...correction, row: 0 }],
      [correction, correction],
      [{ ...correction, action: "exclude" as const }],
    ])
      await expect(previewScopedRoster({ ...input(), resolutions }, make())).rejects.toMatchObject({
        status: 400,
      });
  });
  it("rejects attendance/signature fields instead of interpreting them", async () => {
    await expect(
      previewScopedRoster(
        { ...input(), rows: [{ name: "Synthetic", signature: "" } as never] },
        make(),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
  it("snapshots source before awaiting authorization", async () => {
    const original = input();
    const deps = make();
    deps.readGrants = async () => {
      original.rows[0].name = "Mutated";
      return grants;
    };
    const result = await previewScopedRoster(original, deps);
    expect(result.baseline[0].input.name).toBe("Synthetic One");
  });
  it("rejects missing directory rows rather than treating a failed read as an empty directory", async () => {
    const deps = make();
    deps.readDirectory = async () => ({ termId: "term-1", revision: "v1" }) as never;
    await expect(previewScopedRoster(input(), deps)).rejects.toMatchObject({ status: 503 });
  });
  it("rejects sparse decisions even with a valid source digest", async () => {
    const deps = make();
    const baseline = await previewScopedRoster(input(), deps);
    await expect(
      previewScopedRoster(
        { ...input(), expectedSourceDigest: baseline.sourceDigest, resolutions: new Array(1) },
        deps,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
  it("checks the source limit before enumerating rows", async () => {
    const rows = new Array(5001);
    Object.defineProperty(rows, 0, {
      get() {
        throw new Error("must not read");
      },
    });
    await expect(previewScopedRoster({ ...input(), rows }, make())).rejects.toMatchObject({
      status: 400,
    });
  });
});
