import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OfficerAccountPublic } from "@/server/admin/admin-accounts";
const actions = vi.hoisted(() => ({ invite: vi.fn(), resend: vi.fn(), update: vi.fn() }));
vi.mock("@/server/admin/actions/access", () => ({
  inviteAdminAction: actions.invite,
  resendInviteAction: actions.resend,
  updateAdminAccessAction: actions.update,
}));
vi.mock("@/components/admin/ui/page-title", () => ({ usePageTitle: () => {} }));
import { AccountSetupClient } from "@/components/admin/settings/account-setup-client";
const jsdomModule = process.env.FTE_JSDOM_MODULE;
const account: OfficerAccountPublic = {
  id: "synthetic-account",
  email: "officer@synthetic.invalid",
  officerId: null,
  sections: ["dashboard"],
  active: true,
  state: "invited",
  inviteExpiresAt: "2026-11-19T00:00:00Z",
  version: 3,
  sessionEpoch: 1,
  setupPending: true,
  lastSignInAt: null,
  createdAt: "2026-11-16T00:00:00Z",
  updatedAt: "2026-11-16T00:00:00Z",
};
let dom: { window: Window & typeof globalThis };
let root: Root | undefined;
let container: HTMLDivElement;
const refresh = vi.fn();
const clipboard = vi.fn();
async function mount(accounts: readonly OfficerAccountPublic[] | null = []) {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://synthetic.invalid/admin/settings/accounts",
    pretendToBeVisual: true,
  });
  for (const key of ["window", "document", "navigator", "FormData"] as const)
    vi.stubGlobal(key, key === "window" ? dom.window : dom.window[key]);
  vi.stubGlobal("self", dom.window);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: clipboard },
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root!.render(
      createElement(AccountSetupClient, { initialAccounts: accounts, refreshAccounts: refresh }),
    ),
  );
}
function button(label: string) {
  const found = [...container.querySelectorAll("button")].find(
    (node) => node.textContent === label,
  );
  expect(found).toBeDefined();
  return found!;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
function inviteFields() {
  const form = container.querySelector("form")!;
  form.querySelector<HTMLInputElement>('[name="email"]')!.value = account.email;
  form.querySelector<HTMLInputElement>('[name="confirm"]')!.checked = true;
  return form;
}
async function submit(form: HTMLFormElement) {
  await act(async () => {
    form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  refresh.mockResolvedValue([account]);
  clipboard.mockResolvedValue(undefined);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  vi.unstubAllGlobals();
});
describe.skipIf(!jsdomModule)("mounted account setup", () => {
  it("Scenario: Given a new invitation, Then only mandatory Dashboard is selected and no action happens without email confirmation", async () => {
    await mount();
    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector("h2")?.textContent).toBe("Officer accounts");
    const selected = container.querySelectorAll<HTMLInputElement>('input[name="section"]:checked');
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({ value: "dashboard", disabled: true });
    expect(selected[0]?.parentElement?.textContent).toContain("Dashboard (always included)");
    expect(container.querySelector('input[name="section"][value="clearance"]')).not.toBeNull();
    const form = inviteFields();
    form.querySelector<HTMLInputElement>('[name="confirm"]')!.checked = false;
    await submit(form);
    expect(actions.invite).not.toHaveBeenCalled();
  });
  it("Scenario: Given a successful invitation, Then the setup credential is memory-only and disappears on dismissal and pagehide", async () => {
    await mount();
    actions.invite.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: {
        account,
        setupUrl: "/access/setup?token=synthetic-one-time",
        emailStatus: "test_mode",
      },
    });
    const form = inviteFields();
    form.querySelector<HTMLInputElement>('input[name="section"][value="clearance"]')!.checked =
      true;
    await submit(form);
    expect(actions.invite).toHaveBeenCalledTimes(1);
    const data = actions.invite.mock.calls[0][1] as FormData;
    expect([...data.keys()].sort()).toEqual(["email", "sections"]);
    expect(data.get("sections")).toBe("dashboard,clearance");
    expect(container.querySelector("#admin-invitation-delivery")?.textContent).toContain(
      "This workspace does not send invitation email.",
    );
    expect(container.querySelector("textarea")).not.toBeNull();
    await click("Copy setup link");
    expect(clipboard).toHaveBeenCalledTimes(1);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    await click("Dismiss setup link");
    expect(container.querySelector("textarea")).toBeNull();
    const confirm = [
      ...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ].find((n) => n.parentElement?.textContent?.includes("new setup link"))!;
    await act(async () => confirm.click());
    actions.resend.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { account, setupUrl: "/access/setup?token=synthetic-replacement" },
    });
    await click("Regenerate setup link");
    expect(container.querySelector("textarea")).not.toBeNull();
    await act(async () => window.dispatchEvent(new dom.window.Event("pagehide")));
    expect(container.querySelector("textarea")).toBeNull();
  });
  it("Scenario: Given an unknown invitation outcome, Then no retry or resend runs before explicit refresh and review", async () => {
    await mount();
    actions.invite.mockRejectedValue(Error("synthetic lost response"));
    await submit(inviteFields());
    expect(button("Create invitation").closest("fieldset")!.disabled).toBe(true);
    await submit(container.querySelector("form")!);
    expect(actions.invite).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem("fte-account-write-unconfirmed")).toBe("1");
    expect(container.textContent).toContain("creating another invitation won’t replace its link");
    expect(container.textContent).not.toContain("Repeating it rotates");
    await act(async () => root!.unmount());
    root = createRoot(container);
    await act(async () =>
      root!.render(
        createElement(AccountSetupClient, { initialAccounts: [account], refreshAccounts: refresh }),
      ),
    );
    expect(button("Create invitation").closest("fieldset")!.disabled).toBe(true);
    await click("Refresh list");
    expect(button("Create invitation").closest("fieldset")!.disabled).toBe(true);
    expect(actions.resend).not.toHaveBeenCalled();
    await click("I reviewed the refreshed accounts");
    expect(window.sessionStorage.getItem("fte-account-write-unconfirmed")).toBeNull();
    expect(button("Create invitation").closest("fieldset")!.disabled).toBe(false);
    await submit(inviteFields());
    expect(actions.invite).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("already exists");
    expect(button("Regenerate setup link").disabled).toBe(true);
  });
  it("Scenario: Given an unavailable account list or failed refresh, Then invitations stay blocked", async () => {
    await mount(null);
    refresh.mockRejectedValue(Error("synthetic unavailable"));
    await click("Refresh list");
    expect(button("Create invitation").closest("fieldset")!.disabled).toBe(true);
    expect(actions.invite).not.toHaveBeenCalled();
  });
  it("Scenario: Given an upstream error result, Then the invitation remains blocked until refresh and review", async () => {
    await mount();
    actions.invite.mockResolvedValue({
      ok: false,
      error: { code: "upstream_error", message: "Unconfirmed save" },
    });
    await submit(inviteFields());
    expect(button("Create invitation").closest("fieldset")!.disabled).toBe(true);
    expect(actions.invite).toHaveBeenCalledTimes(1);
  });
  it("Scenario: Given a pending invitation, Then duplicate submit is blocked and a response after pagehide cannot reveal a credential", async () => {
    await mount();
    let finish!: (value: unknown) => void;
    actions.invite.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await submit(inviteFields());
    await submit(container.querySelector("form")!);
    expect(actions.invite).toHaveBeenCalledTimes(1);
    await act(async () => window.dispatchEvent(new dom.window.Event("pagehide")));
    await act(async () =>
      finish({
        ok: true,
        mode: "sandbox",
        data: { account, setupUrl: "/access/setup?token=synthetic-late" },
      }),
    );
    expect(container.querySelector("textarea")).toBeNull();
  });
  it("Scenario: Given an access edit, Then selected sections and the deactivation reason reach the existing action", async () => {
    await mount([account]);
    actions.update.mockResolvedValue({
      ok: true,
      mode: "sandbox",
      data: { ...account, active: false },
    });
    const form = container.querySelectorAll("form")[1];
    form.querySelector<HTMLInputElement>('[name="active"]')!.checked = false;
    form.querySelector<HTMLInputElement>('[name="reason"]')!.value = "Officer term has ended";
    await submit(form);
    expect(actions.update).toHaveBeenCalledTimes(1);
    const data = actions.update.mock.calls[0][1] as FormData;
    expect(data.get("id")).toBe(account.id);
    expect(data.get("sections")).toBe("dashboard");
    expect(data.get("active")).toBe("false");
    expect(data.get("reason")).toBe("Officer term has ended");
    expect(container.textContent).toContain("Access off");
    expect(button("Regenerate setup link").disabled).toBe(true);
  });
});
