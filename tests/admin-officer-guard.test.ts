import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

const nav = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
}));
vi.mock("next/navigation", () => nav);

const cookieJar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    // M9: one cookie name only (plain in non-production); both set is rejected.
    get: (name: string) =>
      cookieJar.token && name === "fte-local-admin" ? { value: cookieJar.token } : undefined,
    set: vi.fn(),
    delete: vi.fn(),
  }),
  headers: async () => ({
    get: (name: string) => {
      if (name === "origin") return "http://localhost:3002";
      if (name === "host") return "localhost:3002";
      return null;
    },
  }),
}));

const actorMock = vi.hoisted(() => ({
  actor: null as { actor: string; requestId: string } | null,
}));
vi.mock("@/server/admin/actor", () => ({
  resolveRequestId: () => "request-guard-test",
  normalizeIdempotencyKey: () => undefined,
  withIdempotencyKey: (ctx: unknown) => ctx,
  getAdminActor: async () => actorMock.actor,
}));

process.env.LOCAL_ADMIN_SESSION_SECRET = "d".repeat(64);

const ctx = { actor: "super-admin@example.test", requestId: "request-guard-test" };

async function officerToken(sections: string[]): Promise<string> {
  const mod = await import("../src/server/admin/admin-accounts");
  mod.__resetOfficerAccountsForTests();
  const invited = await mod.inviteAdmin({ email: "guard@vsu.edu.ph", sections }, ctx);
  if (!invited.ok) throw new Error("invite failed");
  const raw = invited.data.setupUrl.split("token=")[1] ?? "";
  const done = await mod.completeSetup(raw, "a-strong-passphrase-12");
  if (!done.ok) throw new Error("setup failed");
  return done.data.sessionToken;
}

beforeEach(() => {
  vi.clearAllMocks();
  cookieJar.token = undefined;
  actorMock.actor = null;
});

it("rejects permanent deletion by an officer with access to the item section", async () => {
  cookieJar.token = await officerToken(["dashboard", "records"]);
  const { hardDeleteAction } = await import("../src/server/admin/actions/hard-delete");
  const result = await hardDeleteAction("record", "record-abc", "A record", "Reason for removal");
  expect(result).toMatchObject({ ok: false, error: { code: "forbidden" } });
});

describe("officer-aware page guards", () => {
  it("gives the officer exactly the granted sections", async () => {
    cookieJar.token = await officerToken(["dashboard", "records"]);
    const { getAdminAccess } = await import("../src/server/admin/permissions");
    const access = await getAdminAccess();
    expect(access.isSuperAdmin).toBe(false);
    expect(access.sections).toEqual(["dashboard", "records"]);
    expect(access.email).toBe("guard@vsu.edu.ph");
  });

  it("redirects signed-out visitors to /access", async () => {
    const { getAdminAccess } = await import("../src/server/admin/permissions");
    await expect(getAdminAccess()).rejects.toThrow("redirect:/access");
  });

  it("renders the no-access state for a forbidden section", async () => {
    cookieJar.token = await officerToken(["dashboard", "records"]);
    const { requireAdminSection } = await import("../src/server/admin/permissions");
    await expect(requireAdminSection("finances")).rejects.toThrow("not-found");
    const allowed = await requireAdminSection("records");
    expect(allowed.sections).toContain("records");
  });

  it("keeps officers out of the super-admin gate", async () => {
    cookieJar.token = await officerToken(["dashboard", "settings"]);
    const { requireSuperAdmin } = await import("../src/server/admin/permissions");
    await expect(requireSuperAdmin()).rejects.toThrow("redirect:/admin");
  });
});

describe("officer-aware mutation guard", () => {
  it("fails closed on unknown namespaces", async () => {
    cookieJar.token = await officerToken(["dashboard", "records"]);
    const { guardMutation } = await import("../src/server/admin/guard");
    const result = await guardMutation("admin-unknown");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("forbidden");
  });

  it("blocks a forbidden section action without storing", async () => {
    cookieJar.token = await officerToken(["dashboard", "records"]);
    const { guardMutation } = await import("../src/server/admin/guard");
    const blocked = await guardMutation("admin-expenses");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.code).toBe("forbidden");
  });

  it("requires Finances access for receipt selection and removal in both project save paths", async () => {
    cookieJar.token = await officerToken(["dashboard", "projects"]);
    const { guardMutation } = await import("../src/server/admin/guard");
    const { updateProjectAction } = await import("../src/server/admin/actions/projects");
    const { correctEntityAction } = await import("../src/server/admin/actions/corrections");
    expect((await guardMutation("admin-projects")).ok).toBe(true);
    const edit = new FormData();
    edit.set("id", "PROJ-2026-001");
    edit.set("linkedReceipts", '["OR-2026-041"]');
    await expect(updateProjectAction(null, edit)).resolves.toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    const correction = new FormData();
    correction.set("id", "PROJ-2026-001");
    correction.set("kind", "project");
    correction.set("reason", "Remove the linked expense receipt");
    correction.set("patch", '{"linkedReceipt":""}');
    await expect(correctEntityAction(null, correction)).resolves.toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    cookieJar.token = await officerToken(["dashboard", "projects", "finances"]);
    expect((await guardMutation("admin-projects", "finances")).ok).toBe(true);
  });

  it("allows the granted section and keeps the super-only namespace closed", async () => {
    cookieJar.token = await officerToken(["dashboard", "records"]);
    const { guardMutation } = await import("../src/server/admin/guard");
    const allowed = await guardMutation("admin-records");
    expect(allowed.ok).toBe(true);
    const accessOnly = await guardMutation("admin-access");
    expect(accessOnly.ok).toBe(false);
    if (!accessOnly.ok) expect(accessOnly.error.code).toBe("forbidden");
  });

  it("resolves the env super admin past the session check", async () => {
    process.env.LOCAL_ADMIN_USERNAME = "superadmin";
    process.env.LOCAL_ADMIN_PASSWORD_HASH = `scrypt$${"a".repeat(32)}$${"b".repeat(128)}`;
    process.env.LOCAL_ADMIN_SESSION_SECRET = "d".repeat(64);
    process.env.LOCAL_ADMIN_ORIGIN = "http://localhost:3002";
    actorMock.actor = { actor: "superadmin", requestId: "request-guard-test" };
    const { guardMutation } = await import("../src/server/admin/guard");
    const result = await guardMutation("admin-access");
    // Same-origin env super admin resolves past session, origin, throttle.
    expect(result.ok).toBe(true);
    delete process.env.LOCAL_ADMIN_USERNAME;
    delete process.env.LOCAL_ADMIN_PASSWORD_HASH;
    delete process.env.LOCAL_ADMIN_ORIGIN;
  });

  it("requires a session", async () => {
    const { guardMutation } = await import("../src/server/admin/guard");
    const result = await guardMutation("admin-records");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("unauthorized");
  });
});
