import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }),
  // M9/L1: setup applies the pinned-origin check; the mock provides the
  // loopback same-origin pair a real same-origin form POST would send.
  headers: async () => ({
    get: (name: string) => {
      if (name === "origin") return "http://localhost:3002";
      if (name === "host") return "localhost:3002";
      return null;
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const officerAccess = {
  isSuperAdmin: false,
  sections: ["dashboard", "records", "messages", "settings"],
  email: "officer@vsu.edu.ph",
  displayName: "officer@vsu.edu.ph",
};

vi.mock("@/server/admin/permissions", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/server/admin/permissions")>();
  return { ...mod, getAdminAccess: async () => officerAccess };
});
vi.mock("@/server/admin/guard", () => ({
  guardMutation: async () => ({
    ok: true as const,
    mode: "sandbox" as const,
    data: { actor: "officer@vsu.edu.ph", requestId: "request-denial-test" },
  }),
}));

function inviteForm(): FormData {
  const form = new FormData();
  form.set("email", "newbie@vsu.edu.ph");
  form.set("sections", "dashboard,records");
  return form;
}

describe("officers cannot manage access or email", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects inviteAdmin for an officer with the settings section", async () => {
    const { inviteAdminAction } = await import("../src/server/admin/actions/access");
    const before = await (await import("../src/server/admin/admin-accounts")).listAdminAccounts();
    const result = await inviteAdminAction(null, inviteForm());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("forbidden");
    const after = await (await import("../src/server/admin/admin-accounts")).listAdminAccounts();
    expect(after).toHaveLength(before.length);
  });

  it("rejects saveEmailSettings for an officer with the settings section", async () => {
    const { saveEmailSettingsAction } = await import("../src/server/admin/actions/email");
    const form = new FormData();
    form.set("emailFrom", "council@vsu.edu.ph");
    const result = await saveEmailSettingsAction(null, form);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("forbidden");
  });

  it("completes setup through the public action and signs in", async () => {
    process.env.LOCAL_ADMIN_SESSION_SECRET = "e".repeat(64);
    const accounts = await import("../src/server/admin/admin-accounts");
    accounts.__resetOfficerAccountsForTests();
    const invited = await accounts.inviteAdmin(
      { email: "action-setup@vsu.edu.ph", sections: ["dashboard", "records"] },
      { actor: "super-admin@example.test", requestId: "request-action-setup" },
    );
    expect(invited.ok).toBe(true);
    if (!invited.ok) return;
    const token = new URL(invited.data.setupUrl, "http://localhost:3002").searchParams.get("token");
    expect(token).toBeTruthy();
    const { completeSetupAction } = await import("../src/server/admin/actions/access");
    const mismatch = new FormData();
    mismatch.set("token", token ?? "");
    mismatch.set("newPassword", "a-strong-passphrase-12");
    mismatch.set("confirmPassword", "different-passphrase-12");
    expect(await completeSetupAction("", mismatch)).toBe("The passwords do not match. Try again.");
    const form = new FormData();
    form.set("token", token ?? "");
    form.set("newPassword", "a-strong-passphrase-12");
    form.set("confirmPassword", "a-strong-passphrase-12");
    // Redirect throws after the session cookie is set: the setup succeeded.
    await expect(completeSetupAction("", form)).rejects.toThrow("redirect:/admin");
  });

  it("renders the setup form with labelled password fields", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { AccessSetupForm } = await import("../src/components/public/access-setup-form");
    const html = renderToStaticMarkup(
      (await import("react")).createElement(AccessSetupForm, { token: "raw-token" }),
    );
    expect(html).toContain("New password");
    expect(html).toContain("Confirm password");
    expect(html).toContain('name="token"');
    expect(html).toContain("Set password");
  });
});
