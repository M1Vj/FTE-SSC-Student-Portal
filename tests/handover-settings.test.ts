import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import type { OfficerAccountPublic } from "@/server/admin/admin-accounts";

const mocks = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  setup: vi.fn(),
  resend: vi.fn(),
  update: vi.fn(),
  term: vi.fn(),
  login: vi.fn(),
  save: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, unstable_rethrow: vi.fn() }));
vi.mock("../app/(admin)/admin/settings/actions", () => ({ saveSiteSettingsAction: mocks.save }));
vi.mock("../app/(site)/(public)/access/actions", () => ({ login: mocks.login }));
vi.mock("@/server/admin/actions/terms", () => ({ manageTermAction: mocks.term }));
vi.mock("@/server/admin/actions/access", () => ({
  completeSetupAction: mocks.setup,
  resendInviteAction: mocks.resend,
  inviteAdminAction: vi.fn(),
  updateAdminAccessAction: mocks.update,
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  usePageTitle: () => undefined,
  useToast: () => vi.fn(),
  useAnnounce: () => vi.fn(),
}));

const account: OfficerAccountPublic = {
  id: "example",
  email: "officer@example.invalid",
  officerId: null,
  sections: ["dashboard"],
  active: true,
  state: "active",
  inviteExpiresAt: null,
  version: 3,
  sessionEpoch: 1,
  setupPending: false,
  lastSignInAt: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const jsdomModule = process.env.FTE_JSDOM_MODULE;
let root: Root;
let dom: { window: Window & typeof globalThis };
function button(label: string) {
  const scope = document.querySelector("dialog[open]") ?? document;
  const found = [...scope.querySelectorAll("button")].find(
    (b) => b.textContent === label && !b.closest("[hidden]"),
  );
  if (!found) throw new Error(`Missing button ${label}`);
  return found;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
async function fill(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  return input;
}
async function render(node: ReactNode) {
  await act(async () => root.render(node));
}
async function settings(initialTab: "accounts" | "email" | "history" | "homepage" | "footer") {
  const { UnsavedChangesProvider } = await import("@/components/admin/ui/guarded-link");
  const { SettingsClient } = await import("@/components/admin/settings/settings-client");
  const { AccountSetupClient } = await import("@/components/admin/settings/account-setup-client");
  const { EmailSettingsSection } = await import("@/components/admin/settings/email-section");
  window.history.replaceState({}, "", "/admin/settings?tab=" + initialTab);
  const page = createElement(SettingsClient, {
    initial: DEFAULT_SITE_SETTINGS,
    initialTab,
    recentChanges: [],
    auditUnavailable: false,
    terms: [],
    termsUnavailable: false,
    allowCorrections: true,
    capabilities: { canManageAccounts: true, canManageEmail: true, canManageTerms: true },
    accountsPanel: createElement(AccountSetupClient, {
      initialAccounts: [account],
      refreshAccounts: vi.fn(),
    }),
    emailPanel: createElement(EmailSettingsSection),
  });
  await render(createElement(UnsavedChangesProvider, null, page));
}
describe.skipIf(!jsdomModule)("settings handover", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    dom = new JSDOM("<!doctype html><div class='admin-shell'><main></main></div>", {
      url: "https://example.invalid/admin/settings",
      pretendToBeVisual: true,
    });
    for (const key of [
      "window",
      "document",
      "FormData",
      "HTMLElement",
      "HTMLInputElement",
      "Node",
      "Element",
      "navigator",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "getComputedStyle",
    ] as const)
      vi.stubGlobal(key, dom.window[key]);
    vi.stubGlobal("self", window);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.matchMedia = vi.fn(() => ({ matches: true }) as MediaQueryList);
    window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    root = createRoot(document.querySelector("main")!);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    vi.unstubAllGlobals();
  });

  it("keeps a short or mismatched password local and clears stale errors on retry", async () => {
    const { AccessSetupForm } = await import("@/components/public/access-setup-form");
    mocks.setup.mockResolvedValue("Setup is unavailable. Try again later.");
    await render(createElement(AccessSetupForm, { token: "synthetic" }));
    const password = await fill("#setup-password", "short");
    await fill("#setup-confirm", "short");
    await click("Set password");
    expect(mocks.setup).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(password);
    await fill("#setup-password", "long-enough-example");
    const confirm = await fill("#setup-confirm", "different-example");
    await click("Set password");
    expect(document.activeElement).toBe(confirm);
    expect(confirm.getAttribute("aria-invalid")).toBe("true");
    expect(mocks.setup).not.toHaveBeenCalled();
    await fill("#setup-confirm", "long-enough-example");
    await click("Set password");
    expect(mocks.setup).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("unavailable");
    const recovery = document.querySelector('form a[href="/access"]');
    expect(recovery?.getAttribute("rel")).toBe("noreferrer");
    expect(recovery?.parentElement?.textContent).toContain(
      "First, sign in with the password you chose",
    );
    await fill("#setup-confirm", "changed");
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("clears a failed login message with the credentials when the dialog closes", async () => {
    const { AccessForm } = await import("@/components/public/access-form");
    mocks.login.mockResolvedValue(
      "Sign-in could not be confirmed. Check your details or try again later.",
    );
    await render(createElement("dialog", { open: true }, createElement(AccessForm)));
    await fill('[name="username"]', "sample");
    await fill('[name="password"]', "synthetic");
    await click("Sign in");
    expect(document.querySelector('[role="status"]')?.textContent).toContain("try again later");
    await act(async () => {
      document.querySelector("dialog")!.dispatchEvent(new window.Event("close"));
    });
    expect(document.querySelector('[role="status"]')).toBeNull();
  });

  it("preserves a separate invitation when regenerating a link and guards tab changes", async () => {
    mocks.resend.mockResolvedValue({ ok: true, data: { account, setupUrl: "/access/setup" } });
    await settings("accounts");
    const email = await fill('[name="email"]', "new@example.invalid");
    await act(async () =>
      document
        .querySelector<HTMLInputElement>('#officer-accounts input[type="checkbox"]:not([name])')!
        .click(),
    );
    await click("Regenerate setup link");
    expect(mocks.resend).toHaveBeenCalledTimes(1);
    expect(mocks.resend.mock.calls[0][1].get("expectedVersion")).toBe(String(account.version));
    expect(email.value).toBe("new@example.invalid");
    await click("Homepage");
    expect(mocks.router.push).not.toHaveBeenCalled();
    await click("Cancel");
    expect(email.value).toBe("new@example.invalid");
    await click("Homepage");
    await click("Discard and switch");
    expect(mocks.router.push).toHaveBeenCalledWith("/admin/settings?tab=homepage", {
      scroll: false,
    });
  });

  it("protects an SMTP draft on keyboard navigation until reverted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          config: null,
          version: 0,
          passwordSaved: false,
          encryptionAvailable: true,
          source: "empty",
        }),
      }),
    );
    await settings("email");
    const host = await fill('[data-smtp-field="host"] input', "mail.example.invalid");
    await act(async () => {
      button("Email").dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    expect(mocks.router.push).not.toHaveBeenCalled();
    expect(document.querySelector("dialog[open]")?.textContent).toContain("email settings");
    await click("Cancel");
    expect(host.value).toBe("mail.example.invalid");
    await click("Discard changes");
    await click("Homepage");
    expect(mocks.router.push).toHaveBeenCalledOnce();
  });

  it("guards a stale activation with the card version and requires refresh and review", async () => {
    const { AccountSetupClient } = await import("@/components/admin/settings/account-setup-client");
    const refreshAccounts = vi.fn().mockResolvedValue([account]);
    await render(
      createElement(AccountSetupClient, {
        initialAccounts: [{ ...account, active: false, state: "off" }],
        refreshAccounts,
      }),
    );
    mocks.update.mockResolvedValue({
      ok: false,
      error: { code: "conflict", message: "Account changed." },
    });
    await act(async () => document.querySelector<HTMLInputElement>('[name="active"]')!.click());
    expect(document.body.textContent).toContain("Enabling access does not send a setup link");
    await click("Save account access");
    const form: FormData = mocks.update.mock.calls[0][1];
    expect(form.get("expectedVersion")).toBe(String(account.version));
    expect(form.get("active")).toBe("true");
    expect(button("Save account access").matches(":disabled")).toBe(true);
    await click("Refresh list");
    expect(refreshAccounts).not.toHaveBeenCalled();
    await click("Discard and refresh");
    await click("I reviewed the refreshed accounts");
    expect(document.body.textContent).not.toContain("password setup complete");
    expect(mocks.resend).not.toHaveBeenCalled();
  });

  it("restores the accepted Settings tab when Back is cancelled with an unsaved homepage", async () => {
    await settings("homepage");
    const text = await fill("#settings-heroHeadline", "Unsaved homepage");
    await click("Footer");
    await settings("footer");
    expect(text.value).toBe("Unsaved homepage");
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const pop = (tab: string) =>
      act(async () => {
        window.history.replaceState({}, "", "/admin/settings?tab=" + tab);
        window.dispatchEvent(new window.PopStateEvent("popstate", { state: {} }));
      });
    await pop("homepage");
    expect(go).toHaveBeenCalledWith(1);
    await pop("footer");
    expect(button("Leave").disabled).toBe(false);
    await click("Stay");
    expect(text.value).toBe("Unsaved homepage");
    expect(window.location.search).toBe("?tab=footer");
  });

  it("rejects malformed SMTP data and keeps server defaults separate from a new password", async () => {
    const { isSettings } = await import("@/components/admin/settings/email-section");
    const state = {
      config: null,
      version: 0,
      passwordSaved: true,
      encryptionAvailable: true,
      source: "environment",
    };
    for (const config of [[], { host: {} }, { port: "465" }, { security: "invalid" }]) {
      expect(isSettings({ ...state, source: "database", config })).toBe(false);
    }
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => state }));
    await settings("email");
    expect(document.querySelector("#smtp-password")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Password saved");
    expect(document.body.textContent).toContain("cannot be reused");
  });

  it("holds a pending mail test and reports a lost outcome without replaying it", async () => {
    const state = {
      version: 1,
      passwordSaved: true,
      encryptionAvailable: true,
      source: "database",
      config: {
        host: "mail.example.invalid",
        username: "example",
        port: 465,
        security: "tls",
        fromAddress: "a@example.invalid",
      },
    };
    let reject!: (error: Error) => void;
    const request = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => state })
      .mockImplementationOnce(
        () =>
          new Promise((_, fail) => {
            reject = fail;
          }),
      )
      .mockResolvedValue({ ok: true, json: async () => state });
    vi.stubGlobal("fetch", request);
    await settings("email");
    await click("Send test email");
    await click("Homepage");
    expect(mocks.router.push).not.toHaveBeenCalled();
    await fill('[data-smtp-field="host"] input', "new.example.invalid");
    expect(button("Save email settings").disabled).toBe(true);
    expect(document.body.textContent).toContain(
      "settings stay in use until you save a replacement",
    );
    await act(async () => reject(new Error("lost response")));
    expect(document.body.textContent).toContain("could not be confirmed");
    await render(null);
    await settings("email");
    expect(document.body.textContent).toContain("could not be confirmed");
    expect(request).toHaveBeenCalledTimes(3);
    expect(button("Send test email").disabled).toBe(true);
    await click("I checked the inbox");
    expect(button("Send test email").disabled).toBe(false);
    expect(request).toHaveBeenCalledTimes(3);
    request.mockResolvedValueOnce({ ok: true, json: async () => ({ status: "unconfirmed" }) });
    await click("Send test email");
    expect(button("Send test email").disabled).toBe(true);
    expect(window.sessionStorage.getItem("fte-smtp-test-unconfirmed")).toBe("1");
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("states which Lists fields reset and which saved settings survive", async () => {
    await settings("history");
    await click("Reset public homepage & lists");
    const dialog = document.querySelector("dialog[open]")!;
    expect(dialog.textContent).toContain("student detail placeholders");
    expect(dialog.textContent).toContain(
      "Saved list options and the attendance privacy notice stay unchanged",
    );
  });

  it("retains the site draft when the server action loses the save response", async () => {
    mocks.save.mockRejectedValue(new Error("synthetic interruption"));
    await settings("homepage");
    await fill("#settings-heroHeadline", "Keep this draft");
    await click("Save changes");
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(document.querySelector<HTMLTextAreaElement>("#settings-heroHeadline")?.value).toBe(
      "Keep this draft",
    );
    expect(document.querySelector("#settings-save-errors")?.textContent).toContain(
      "could not be confirmed",
    );
    expect(button("Reload")).toBeTruthy();
  });

  it("identifies an archived draft's publication consequence before submitting", async () => {
    const { TermsSection } = await import("@/components/admin/settings/terms-section");
    const term = {
      id: "t",
      academicYear: "2025-2026",
      semester: "First Semester" as const,
      label: "Fall",
      startsOn: "2025-08-01",
      endsOn: "2025-12-01",
      openingCents: 0,
      isCurrent: false,
      isPublished: false,
      updatedAt: "2026-01-01T00:00:00Z",
    };
    const props = { audit: [], unavailable: false, allowCorrections: true, action: mocks.term };
    await render(createElement(TermsSection, { ...props, initial: [], unavailable: true }));
    expect(document.getElementById("terms")?.textContent).not.toContain("Add term");
    await click("Retry");
    expect(mocks.router.refresh).toHaveBeenCalledOnce();
    await render(
      createElement(TermsSection, { ...props, initial: [{ ...term, publicationStatus: "draft" }] }),
    );
    await click("Archive");
    expect(document.querySelector("dialog")?.textContent).toContain(
      "Restoring it later will publish it",
    );
    await click("Cancel");
    await render(
      createElement(TermsSection, {
        ...props,
        initial: [{ ...term, publicationStatus: "archived" }],
      }),
    );
    await click("Restore");
    expect(document.querySelector("dialog")?.textContent).toContain(
      "Restoring publishes this term",
    );
    expect(document.querySelector("dialog")?.textContent).toContain("2025–2026");
    expect(mocks.term).not.toHaveBeenCalled();
  });

  it("returns correction errors to the actual editable field without losing the draft", async () => {
    const { TermsSection } = await import("@/components/admin/settings/terms-section");
    mocks.term.mockResolvedValue({
      ok: false,
      error: {
        code: "invalid_input",
        message: "Term input is invalid.",
        fieldErrors: { academicYear: "Use consecutive years." },
      },
    });
    await render(
      createElement(TermsSection, {
        initial: [
          {
            id: "t",
            academicYear: "2025-2026",
            semester: "First Semester",
            label: "Fall",
            startsOn: "2025-08-01",
            endsOn: "2025-12-01",
            openingCents: 0,
            isCurrent: true,
            isPublished: true,
            updatedAt: "2026-01-01T00:00:00Z",
          },
        ],
        audit: [],
        unavailable: false,
        allowCorrections: true,
        action: mocks.term,
      }),
    );
    await click("Correct");
    await fill('[placeholder="2027-2028"]', "2025-2028");
    await click("Review correction");
    await fill("dialog textarea", "Synthetic correction reason");
    await click("Save correction");
    expect(mocks.term).toHaveBeenCalledTimes(1);
    const field = document.querySelector<HTMLInputElement>('dialog [aria-invalid="true"]');
    expect(field?.value).toBe("2025-2028");
    await act(async () =>
      document.querySelector<HTMLAnchorElement>('dialog [role="alert"] a')!.click(),
    );
    expect(document.activeElement).toBe(field);
    await fill('[placeholder="2027-2028"]', "2025-2026");
    await click("Review correction");
    expect(document.querySelector<HTMLTextAreaElement>("dialog textarea")?.value).toBe(
      "Synthetic correction reason",
    );
  });
});
