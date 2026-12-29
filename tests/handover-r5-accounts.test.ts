import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountSetupClient } from "@/components/admin/settings/account-setup-client";
import type { EmailStatus, OfficerAccountPublic } from "@/server/admin/admin-accounts";

const actions = vi.hoisted(() => ({ invite: vi.fn(), resend: vi.fn(), update: vi.fn() }));
vi.mock("@/server/admin/actions/access", () => ({
  inviteAdminAction: actions.invite,
  resendInviteAction: actions.resend,
  updateAdminAccessAction: actions.update,
}));
vi.mock("@/components/admin/ui/page-title", () => ({ usePageTitle: () => {} }));

const account: OfficerAccountPublic = {
  id: "synthetic",
  email: "officer@synthetic.invalid",
  officerId: null,
  sections: ["dashboard", "events"],
  active: true,
  state: "active",
  version: 3,
  sessionEpoch: 1,
  setupPending: false,
  inviteExpiresAt: null,
  lastSignInAt: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const jsdomModule = process.env.FTE_JSDOM_MODULE;
const clipboard = vi.fn();
const status = () => document.querySelector('.admin-accounts > [role="status"]')!.textContent!;
const delivery = () => document.querySelector("#admin-invitation-delivery")!.textContent!;
const editor = () => document.forms[1]!;
const field = (selector: string) => editor().querySelector<HTMLInputElement>(selector)!;
async function click(label: string) {
  const button = [...document.querySelectorAll("button")].find(
    (node) => node.textContent === label,
  )!;
  expect(button.matches(":disabled")).toBe(false);
  await act(async () => button.click());
}

async function saveAccess(active: boolean, sections: OfficerAccountPublic["sections"]) {
  actions.update.mockResolvedValueOnce({
    ok: true,
    mode: "sandbox",
    data: { ...account, version: 5, active, state: active ? "active" : "off", sections },
  });
  await act(async () => field('[value="projects"]').click());
  if (!active) {
    await act(async () => field('[name="active"]').click());
    field('[name="reason"]').value = "Officer term ended";
  }
  await click("Save account access");
  expect(actions.update).toHaveBeenCalledOnce();
  const data: FormData = actions.update.mock.calls[0][1];
  expect(data.get("sections")).toBe("dashboard,projects,events");
  expect(data.get("expectedVersion")).toBe("3");
  expect(data.get("active")).toBe(String(active));
}

function linkResult(emailStatus?: EmailStatus) {
  return {
    ok: true,
    mode: "sandbox",
    data: {
      account: { ...account, state: "invited", setupPending: true, version: 4 },
      setupUrl: "/access/setup?token=synthetic-only",
      emailStatus,
    },
  };
}
async function invite(emailStatus?: EmailStatus) {
  actions.invite.mockResolvedValueOnce(linkResult(emailStatus));
  document.querySelector<HTMLInputElement>('[name="email"]')!.value = account.email;
  await act(async () => document.querySelector<HTMLInputElement>('[name="confirm"]')!.click());
  await click("Create invitation");
  expect(actions.invite).toHaveBeenCalledOnce();
  expect(document.querySelector("textarea")?.value).toContain("synthetic-only");
}
async function clearLink(event: string) {
  if (event === "dismiss") await click("Dismiss setup link");
  else if (event === "pagehide") {
    await act(async () => {
      window.dispatchEvent(new window.Event("pagehide"));
    });
  } else {
    for (const value of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, value });
      await act(async () => {
        document.dispatchEvent(new window.Event("visibilitychange"));
      });
    }
  }
  expect(document.querySelector("textarea")).toBeNull();
  expect(document.body.innerHTML).not.toContain("synthetic-only");
  expect(window.localStorage.length).toBe(0);
  expect(window.sessionStorage.length).toBe(0);
}

describe.skipIf(!jsdomModule)("account write outcomes", () => {
  let win: Window & typeof globalThis;
  let root: Root;
  beforeEach(async () => {
    vi.resetAllMocks();
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    win = new JSDOM("<main></main>", {
      url: "https://synthetic.invalid/admin/settings/accounts",
      pretendToBeVisual: true,
    }).window;
    vi.stubGlobal("window", win);
    vi.stubGlobal("self", win);
    for (const key of ["document", "navigator", "FormData"] as const) vi.stubGlobal(key, win[key]);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    Object.defineProperty(win.navigator, "clipboard", { value: { writeText: clipboard } });
    root = createRoot(document.querySelector("main")!);
  });
  async function mount(initialAccounts: OfficerAccountPublic[] = []) {
    await act(async () =>
      root.render(createElement(AccountSetupClient, { initialAccounts, refreshAccounts: vi.fn() })),
    );
  }
  afterEach(async () => {
    await act(async () => root.unmount());
    win.close();
    vi.unstubAllGlobals();
  });

  it.each([
    { sections: ["dashboard", "events", "records"] },
    { sections: ["dashboard", "events"] },
    { sections: ["dashboard", "events", "projects", "records"] },
  ] satisfies { sections: OfficerAccountPublic["sections"] }[])(
    "reports only confirmed revocation and keeps the server sections $sections",
    async ({ sections }) => {
      await mount([account]);
      await saveAccess(false, sections);
      expect(status()).toContain("Access is off");
      expect(status()).toMatch(/saved sections differ from your selection/i);
      expect(status()).toMatch(/review.*before.*enabling access/i);
      expect(status()).not.toMatch(/access saved/i);
      expect(field('[name="active"]').checked).toBe(false);
      expect(
        [...editor().querySelectorAll<HTMLInputElement>('[name="section"]:checked')]
          .map((input) => input.value)
          .sort(),
      ).toEqual([...sections].sort());
      expect(editor().textContent).not.toContain("Discard account edits");
      expect(window.sessionStorage.length).toBe(0);
      expect(actions.resend).not.toHaveBeenCalled();
      expect(actions.update).toHaveBeenCalledOnce();
    },
  );

  it("uses the returned version and sections only after an explicit reactivation", async () => {
    await mount([account]);
    const sections: OfficerAccountPublic["sections"] = ["dashboard", "records"];
    await saveAccess(false, sections);
    await act(async () => field('[name="active"]').click());
    expect(actions.update).toHaveBeenCalledOnce();
    expect(field('[name="reason"]').value).toBe("");
    actions.update.mockResolvedValueOnce({
      ok: true,
      mode: "sandbox",
      data: { ...account, version: 6, sections, state: "setup_required" },
    });
    await click("Save account access");
    expect(actions.update).toHaveBeenCalledTimes(2);
    const data: FormData = actions.update.mock.calls[1][1];
    expect(data.get("expectedVersion")).toBe("5");
    expect(data.get("sections")).toBe("dashboard,records");
    expect(data.has("reason")).toBe(false);
    expect(status()).toContain("Regenerate the setup link");
    expect(actions.resend).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "accepts the same sections in a different order with active=%s",
    async (active) => {
      await mount([account]);
      await saveAccess(active, ["projects", "events", "dashboard"]);
      expect(status()).toBe("Account access saved.");
      expect(field('[value="projects"]').checked).toBe(true);
      expect(field('[name="active"]').checked).toBe(active);
    },
  );

  it.each([
    ["failed", "visibilitychange", "could not send"],
    ["not_configured", "pagehide", "email is unavailable"],
    ["test_mode", "dismiss", "does not send"],
    [undefined, "visibilitychange", "could not be confirmed"],
  ] as const)(
    "updates both manual delivery notices for %s after %s",
    async (outcome, event, detail) => {
      await mount();
      await invite(outcome);
      expect(status()).toMatch(/share the setup link securely/i);
      await clearLink(event);
      for (const message of [status(), delivery()]) {
        expect(message).toContain(detail);
        expect(message).not.toMatch(/share the setup link|copy it/i);
        expect(message).toMatch(/link.*no longer visible/i);
        expect(message).toMatch(/regenerate.*only if/i);
      }
      expect(actions.resend).not.toHaveBeenCalled();
    },
  );

  it("preserves mail server acceptance without claiming receipt after pagehide", async () => {
    await mount();
    await invite("sent");
    clipboard.mockResolvedValueOnce(undefined);
    await click("Copy setup link");
    expect(document.body.textContent).toContain("Setup link copied.");
    await clearLink("pagehide");
    expect(document.body.textContent).not.toContain("Setup link copied.");
    for (const message of [status(), delivery()]) {
      expect(message).toContain("The mail server accepted the invitation.");
      expect(message).toContain("check their inbox");
      expect(message).not.toMatch(/share the setup link|regenerate|was delivered/i);
    }
  });

  it("keeps regeneration recovery accurate when a clipboard failure arrives after hiding", async () => {
    await mount([account]);
    actions.resend.mockResolvedValueOnce(linkResult("failed"));
    await act(async () => field('input[type="checkbox"]:not([name])').click());
    await click("Regenerate setup link");
    expect(actions.resend).toHaveBeenCalledOnce();
    expect(status()).toMatch(/share the setup link securely/i);
    let reject!: (reason: Error) => void;
    clipboard.mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    await click("Copy setup link");
    expect(clipboard).toHaveBeenCalledOnce();
    await clearLink("visibilitychange");
    await act(async () => reject(new Error("Clipboard unavailable")));
    expect(status()).toMatch(/link.*no longer visible/i);
    expect(document.body.textContent).not.toMatch(/copy it manually|share the setup link/i);
    expect(delivery()).toContain("Delivery status appears");
    expect(actions.resend).toHaveBeenCalledOnce();
  });
});
