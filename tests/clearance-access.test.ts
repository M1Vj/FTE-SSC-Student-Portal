import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { resolveClearanceAccess, requireClearanceAccess } from "../src/server/clearance/access";
const grant = (action = "read", extra = {}) => ({
  subject: "officer:1",
  termId: "term-1",
  action,
  role: action === "sign" ? "finance" : null,
  active: true,
  ...extra,
});
describe("clearance access", () => {
  it("denies capabilities without explicit grants", () => {
    expect(resolveClearanceAccess("env:admin", "term-1", [])).toEqual({
      actor: "env:admin",
      canView: false,
      canConfigure: false,
      canOverride: false,
      canRevoke: false,
      canVerifyManual: false,
      signoffRoles: [],
    });
  });
  it("scopes actor and term exactly", () => {
    expect(
      resolveClearanceAccess("officer:1", "term-1", [
        grant("read", { subject: "officer:2" }),
        grant("read", { termId: "term-2" }),
      ]).canView,
    ).toBe(false);
  });
  it("separates manual verification from waiver and signing", () => {
    const a = resolveClearanceAccess("officer:1", "term-1", [grant(), grant("verify_manual")]);
    expect(a.canVerifyManual).toBe(true);
    expect(a.canOverride).toBe(false);
    expect(a.signoffRoles).toEqual([]);
    expect(
      resolveClearanceAccess("officer:1", "term-1", [grant(), grant("override")]).canVerifyManual,
    ).toBe(false);
  });
  it("does not let signing imply view", () => {
    expect(resolveClearanceAccess("officer:1", "term-1", [grant("sign")]).signoffRoles).toEqual([]);
  });
  it("grants only assigned signing roles", () => {
    const a = resolveClearanceAccess("officer:1", "term-1", [
      grant(),
      grant("sign"),
      grant("sign"),
      grant("override"),
      grant("sign", { role: "dean", active: false }),
    ]);
    expect(a.signoffRoles).toEqual(["finance"]);
    expect(a.canOverride).toBe(true);
    expect(a.canRevoke).toBe(false);
    expect(a.canConfigure).toBe(false);
  });
  it.each([
    null,
    {},
    [null],
    new Array(1),
    [grant("sign", { role: null })],
    [grant("read", { role: "dean" })],
    [grant("read", { active: "true" })],
    [grant("admin")],
    [grant("read", { subject: " " })],
  ])("fails closed on malformed rows %j", (rows) => {
    expect(() => resolveClearanceAccess("officer:1", "term-1", rows)).toThrow();
  });
  it.each([null, "", "anonymous", "officer:", "officer:1\u200b"])(
    "rejects invalid identity %s",
    (subject) => {
      expect(() => resolveClearanceAccess(subject, "term-1", [])).toThrow();
    },
  );
  it("does not query grants when unauthenticated", async () => {
    const readGrants = vi.fn();
    await expect(
      requireClearanceAccess("term-1", { authenticatedSubject: async () => null, readGrants }),
    ).rejects.toMatchObject({ status: 401 });
    expect(readGrants).not.toHaveBeenCalled();
  });
  it("returns unavailable on failed permission load", async () => {
    await expect(
      requireClearanceAccess("term-1", {
        authenticatedSubject: async () => "officer:1",
        readGrants: async () => {
          throw Error("private database detail");
        },
      }),
    ).rejects.toMatchObject({ status: 503, message: "Clearance permissions are unavailable." });
  });
  it("reevaluates revocation every request", async () => {
    const readGrants = vi.fn().mockResolvedValueOnce([grant()]).mockResolvedValueOnce([]);
    const deps = { authenticatedSubject: async () => "officer:1", readGrants };
    expect((await requireClearanceAccess("term-1", deps)).canView).toBe(true);
    await expect(requireClearanceAccess("term-1", deps)).rejects.toMatchObject({ status: 403 });
    expect(readGrants).toHaveBeenCalledTimes(2);
  });
});
