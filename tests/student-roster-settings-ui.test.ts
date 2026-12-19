import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentProps, type ReactElement } from "react";
import type { Root } from "react-dom/client";
import { execFileSync } from "node:child_process";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  getAdminAccess: vi.fn(),
  requireAdminSection: vi.fn(),
  clearanceSetupAvailable: vi.fn(),
  hasClearanceOfficerAccess: vi.fn(),
  readClearanceOperatorSession: vi.fn(),
  hasRosterOperatorAccess: vi.fn(),
  getSiteSettings: vi.fn(),
  listAudit: vi.fn(),
  listTerms: vi.fn(),
  getAdminSettings: vi.fn(),
}));

vi.mock("@/server/admin/permissions", () => ({
  getAdminAccess: mocks.getAdminAccess,
  requireAdminSection: mocks.requireAdminSection,
}));
vi.mock("@/server/clearance/installed-runtime", () => ({
  clearanceSetupAvailable: mocks.clearanceSetupAvailable,
  hasClearanceOfficerAccess: mocks.hasClearanceOfficerAccess,
}));
vi.mock("@/server/clearance/operator-session", () => ({
  readClearanceOperatorSession: mocks.readClearanceOperatorSession,
}));
vi.mock("@/server/clearance/roster-settings-runtime", () => ({
  hasRosterOperatorAccess: mocks.hasRosterOperatorAccess,
}));
vi.mock("@/server/admin/reader", () => ({
  adminReader: {
    for: () => ({
      getSiteSettings: mocks.getSiteSettings,
      listAudit: mocks.listAudit,
      listTerms: mocks.listTerms,
      getAdminSettings: mocks.getAdminSettings,
    }),
  },
}));
vi.mock("@/server/admin/get-store", () => ({
  getAdminStore: () => ({
    getOptionListUsage: async () => null,
  }),
}));
vi.mock("@/components/admin/settings/settings-client", () => ({
  SettingsClient: () => null,
}));
vi.mock("@/components/admin/settings/corrections-e2e-test-control", () => ({
  CorrectionsE2ETestControl: () => null,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw Error("not-found");
  },
  redirect: (url: string) => {
    throw Error(`redirect:${url}`);
  },
  usePathname: () => "/admin/settings/roster",
  useRouter: () => ({ prefetch() {}, push() {}, replace() {} }),
  useSearchParams: () => new URLSearchParams(),
}));

import RosterPage from "../app/(admin)/admin/settings/roster/page";
import AdminSettingsPage from "../app/(admin)/admin/settings/page";
import { ClearanceOperatorSetup } from "@/components/admin/clearance/operator-setup";
import {
  StudentRosterSection,
  migrateLegacyClearanceRosterRecovery,
  readRosterSetupRecovery,
  writeRosterSetupRecovery,
  type RosterSetupRecovery,
} from "@/components/admin/settings/student-roster-section";
import { previewRosterImport, type RosterImportRow } from "@/domain/student-roster-import";
import {
  PageTitleProvider,
  fallbackPageTitle,
  useCurrentPageTitle,
} from "@/components/admin/ui/page-title";
import { projectConfigurationEnvelope } from "@/domain/clearance-configuration";
import { ClearanceAccessError } from "@/server/clearance/access";

const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
const sessionKey = "a".repeat(64);
const rosterUuid = "00000000-0000-4000-8000-000000000011";
const secondRosterUuid = "00000000-0000-4000-8000-000000000012";
const thirdRosterUuid = "00000000-0000-4000-8000-000000000013";
const initUuid = "00000000-0000-4000-8000-000000000022";
const stageDigest = "d".repeat(64);
const rfc4122Uuid = (n: number) =>
  `00000000-0000-${(1 + (n % 5)).toString()}000-${["8", "9", "a", "b"][n % 4]}000-${String(n).padStart(12, "0")}`;

const payload = (result: unknown) =>
  new Response(JSON.stringify({ sessionKey, result }), {
    headers: { "Content-Type": "application/json" },
  });

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
}

let dom: { window: Window & typeof globalThis } | undefined;
let root: Root | undefined;

beforeEach(() => {
  mocks.getAdminAccess.mockReset().mockResolvedValue({
    isSuperAdmin: true,
    sections: ["dashboard", "settings"],
  });
  mocks.requireAdminSection.mockReset().mockResolvedValue({
    isSuperAdmin: true,
    sections: ["dashboard", "settings"],
  });
  mocks.clearanceSetupAvailable.mockReset().mockReturnValue(true);
  mocks.hasClearanceOfficerAccess.mockReset().mockResolvedValue(false);
  mocks.readClearanceOperatorSession.mockReset().mockResolvedValue({
    subject: "primary:00000000-0000-4000-8000-000000000071",
    primaryEpoch: 3,
  });
  mocks.hasRosterOperatorAccess.mockReset().mockResolvedValue(true);
  mocks.getSiteSettings.mockReset().mockResolvedValue({
    councilId: "fte-ssc",
    sections: [],
    optionListsAvailable: false,
  });
  mocks.listAudit.mockReset().mockResolvedValue([]);
  mocks.listTerms.mockReset().mockResolvedValue([]);
  mocks.getAdminSettings.mockReset().mockResolvedValue({ allowCorrections: false });
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  dom = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mountInJsdom(send: typeof fetch) {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const instance = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://synthetic.example.test",
  });
  dom = instance;
  vi.stubGlobal("window", instance.window);
  vi.stubGlobal("self", instance.window);
  vi.stubGlobal("document", instance.window.document);
  vi.stubGlobal("navigator", instance.window.navigator);
  vi.stubGlobal("sessionStorage", instance.window.sessionStorage);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", send);
  return instance.window;
}

async function renderMounted(element: ReactElement, win: Window & typeof globalThis) {
  const { createRoot } = await import("react-dom/client");
  const container = win.document.createElement("div");
  win.document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(element));
  return container;
}

function button(container: HTMLElement, label: string) {
  const found = [...container.querySelectorAll("button")].find(
    (el) => el.textContent?.trim() === label,
  );
  expect(found, `Expected button "${label}"`).toBeDefined();
  return found!;
}

function maybeButton(container: HTMLElement, label: string) {
  return [...container.querySelectorAll("button")].find((el) => el.textContent?.trim() === label);
}

function rowFieldset(container: HTMLElement, rowNumber: number) {
  const found = [...container.querySelectorAll("fieldset")].find(
    (el) => el.querySelector(":scope > legend")?.textContent?.trim() === `Source row ${rowNumber}`,
  );
  expect(found, `Expected fieldset for Source row ${rowNumber}`).toBeDefined();
  return found!;
}

function TitleProbe() {
  const { title, parent } = useCurrentPageTitle();
  return createElement(
    "output",
    { "data-testid": "page-title" },
    `${title}|${parent?.label ?? ""}|${parent?.href ?? ""}`,
  );
}

function inputByLabel(container: HTMLElement, labelText: string) {
  const label = [...container.querySelectorAll("label")].find((el) =>
    el.textContent?.includes(labelText),
  );
  expect(label).toBeDefined();
  const input = label!.querySelector("input");
  expect(input).not.toBeNull();
  return input!;
}

async function setInputValue(input: HTMLInputElement, value: string) {
  await act(async () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      dom!.window.HTMLInputElement.prototype,
      "value",
    )!;
    descriptor.set!.call(input, value);
    input.dispatchEvent(new dom!.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new dom!.window.Event("change", { bubbles: true }));
  });
}

async function uploadRoster(container: HTMLElement, name: string, bytes: Buffer) {
  const input = inputByLabel(container, "Import Excel (.xlsx) or CSV file");
  const file = new File([new Uint8Array(bytes)], name);
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  const reset = new Promise<void>((resolve) => {
    vi.spyOn(input, "value", "set").mockImplementation(() => resolve());
  });
  await act(async () => {
    input.dispatchEvent(new dom!.window.Event("change", { bubbles: true }));
    await reset;
  });
}

describe("student roster recovery storage and migration", () => {
  it("round-trips valid recovery state per key including dismissedHandles and rejects malformed records", () => {
    const s = memoryStorage();
    const value: RosterSetupRecovery = { rosterHandle: rosterUuid, pending: "roster" };
    writeRosterSetupRecovery(s, `fte-roster-setup:${sessionKey}`, value);
    expect(readRosterSetupRecovery(s, `fte-roster-setup:${sessionKey}`)).toEqual(value);
    expect(readRosterSetupRecovery(s, `fte-roster-setup:${"b".repeat(64)}`)).toEqual({});

    writeRosterSetupRecovery(s, "handle-only", { rosterHandle: rosterUuid });
    expect(readRosterSetupRecovery(s, "handle-only")).toEqual({ rosterHandle: rosterUuid });

    const withDismissed: RosterSetupRecovery = {
      rosterHandle: rosterUuid,
      pending: "roster",
      dismissedHandles: [secondRosterUuid],
    };
    writeRosterSetupRecovery(s, "with-dismissed", withDismissed);
    expect(readRosterSetupRecovery(s, "with-dismissed")).toEqual(withDismissed);

    const dismissedOnly: RosterSetupRecovery = {
      dismissedHandles: [rosterUuid, secondRosterUuid],
    };
    writeRosterSetupRecovery(s, "dismissed-only", dismissedOnly);
    expect(readRosterSetupRecovery(s, "dismissed-only")).toEqual(dismissedOnly);

    writeRosterSetupRecovery(s, "dismissed-empty", { dismissedHandles: [] });
    expect(readRosterSetupRecovery(s, "dismissed-empty")).toEqual({ dismissedHandles: [] });

    const fiftyHandles = Array.from({ length: 50 }, (_, i) => rfc4122Uuid(i + 1));
    writeRosterSetupRecovery(s, "dismissed-cap", { dismissedHandles: fiftyHandles });
    expect(readRosterSetupRecovery(s, "dismissed-cap")).toEqual({
      dismissedHandles: fiftyHandles,
    });

    for (const bad of [
      null,
      [],
      { studentName: "private" },
      { initId: initUuid },
      { rosterHandle: "invalid" },
      { pending: "roster" },
      { pending: "initialization" },
      { pending: "retry" },
      { rosterHandle: rosterUuid, pending: "initialization" },
      { dismissedHandles: "not-an-array" },
      { dismissedHandles: {} },
      { dismissedHandles: null },
      { dismissedHandles: [123] },
      { dismissedHandles: ["invalid"] },
      { dismissedHandles: ["00000000-0000-0000-8000-000000000011"] },
      { dismissedHandles: ["00000000-0000-6000-8000-000000000011"] },
      { dismissedHandles: ["00000000-0000-4000-0000-000000000011"] },
      { dismissedHandles: Array.from({ length: 51 }, (_, i) => rfc4122Uuid(i + 1)) },
    ]) {
      s.setItem("bad-record", JSON.stringify(bad));
      expect(() => readRosterSetupRecovery(s, "bad-record")).toThrow();
    }
    s.setItem("bad-json", "{");
    expect(() => readRosterSetupRecovery(s, "bad-json")).toThrow();
  });

  it("requires successful storage write and exact readback verification", () => {
    expect(() =>
      writeRosterSetupRecovery({ getItem: () => null, setItem: () => {} }, "k", {
        rosterHandle: rosterUuid,
      }),
    ).toThrow();
    expect(() =>
      writeRosterSetupRecovery({ getItem: () => '{"different":true}', setItem: () => {} }, "k", {
        rosterHandle: rosterUuid,
      }),
    ).toThrow();
    expect(() =>
      writeRosterSetupRecovery(
        {
          getItem: () => null,
          setItem: () => {
            throw Error("quota");
          },
        },
        "k",
        { rosterHandle: rosterUuid },
      ),
    ).toThrow();
  });

  it("migrates legacy rosterHandle into fte-roster-setup while preserving initId on fte-clearance-setup and dismissedHandles on fte-roster-setup", () => {
    const s = memoryStorage();
    const legacyKey = `fte-clearance-setup:${sessionKey}`;
    const rosterKey = `fte-roster-setup:${sessionKey}`;

    s.setItem(
      legacyKey,
      JSON.stringify({ rosterHandle: rosterUuid, initId: initUuid, pending: "roster" }),
    );
    const migrated = migrateLegacyClearanceRosterRecovery(s, sessionKey);
    expect(migrated).toEqual({ rosterHandle: rosterUuid, pending: "roster" });
    expect(readRosterSetupRecovery(s, rosterKey)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });
    const preservedLegacy = JSON.parse(s.getItem(legacyKey)!);
    expect(preservedLegacy).toEqual({ initId: initUuid });
    expect(preservedLegacy.rosterHandle).toBeUndefined();
    expect(preservedLegacy.pending).not.toBe("roster");

    const s2 = memoryStorage();
    s2.setItem(legacyKey, JSON.stringify({ rosterHandle: rosterUuid, pending: "roster" }));
    migrateLegacyClearanceRosterRecovery(s2, sessionKey);
    expect(readRosterSetupRecovery(s2, rosterKey)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });
    expect(s2.getItem(legacyKey)).toBeNull();

    const s3 = memoryStorage();
    s3.setItem(legacyKey, JSON.stringify({ initId: initUuid, pending: "initialization" }));
    expect(migrateLegacyClearanceRosterRecovery(s3, sessionKey)).toEqual({});
    expect(readRosterSetupRecovery(s3, rosterKey)).toEqual({});
    expect(JSON.parse(s3.getItem(legacyKey)!)).toEqual({
      initId: initUuid,
      pending: "initialization",
    });

    const s4 = memoryStorage();
    writeRosterSetupRecovery(s4, rosterKey, { rosterHandle: secondRosterUuid, pending: "roster" });
    s4.setItem(
      legacyKey,
      JSON.stringify({ rosterHandle: rosterUuid, initId: initUuid, pending: "roster" }),
    );
    expect(migrateLegacyClearanceRosterRecovery(s4, sessionKey)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
    });
    expect(readRosterSetupRecovery(s4, rosterKey)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
    });

    // Preserves dismissedHandles when migrating legacy rosterHandle into fte-roster-setup
    const s5 = memoryStorage();
    writeRosterSetupRecovery(s5, rosterKey, { dismissedHandles: [secondRosterUuid] });
    s5.setItem(
      legacyKey,
      JSON.stringify({ rosterHandle: rosterUuid, initId: initUuid, pending: "roster" }),
    );
    expect(migrateLegacyClearanceRosterRecovery(s5, sessionKey)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
      dismissedHandles: [secondRosterUuid],
    });
    expect(readRosterSetupRecovery(s5, rosterKey)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
      dismissedHandles: [secondRosterUuid],
    });
    expect(JSON.parse(s5.getItem(legacyKey)!)).toEqual({ initId: initUuid });

    // Preserves both active handle and dismissedHandles when rosterKey already holds a handle
    const s6 = memoryStorage();
    writeRosterSetupRecovery(s6, rosterKey, {
      rosterHandle: secondRosterUuid,
      pending: "roster",
      dismissedHandles: [thirdRosterUuid],
    });
    s6.setItem(
      legacyKey,
      JSON.stringify({ rosterHandle: rosterUuid, initId: initUuid, pending: "roster" }),
    );
    expect(migrateLegacyClearanceRosterRecovery(s6, sessionKey)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
      dismissedHandles: [thirdRosterUuid],
    });
    expect(readRosterSetupRecovery(s6, rosterKey)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
      dismissedHandles: [thirdRosterUuid],
    });
  });

  it("fails closed on malformed legacy fte-clearance-setup:* records without mutating bytes, while leaving valid non-roster legacy records intact", () => {
    const legacyKey = `fte-clearance-setup:${sessionKey}`;
    const rosterKey = `fte-roster-setup:${sessionKey}`;

    const malformedPayloads = [
      '{"rosterHandle":"1111',
      "[]",
      '"string"',
      JSON.stringify({ rosterHandle: "bad-id" }),
      JSON.stringify({ pending: "roster" }),
      JSON.stringify({ extra: true }),
      JSON.stringify({ pending: "initialization" }),
      JSON.stringify({ initId: "bad-id" }),
    ];

    for (const rawBytes of malformedPayloads) {
      const s = memoryStorage();
      s.setItem(legacyKey, rawBytes);
      expect(() => migrateLegacyClearanceRosterRecovery(s, sessionKey), rawBytes).toThrow(
        /Recovery storage unavailable/,
      );
      expect(s.getItem(legacyKey), rawBytes).toBe(rawBytes);
      expect(s.getItem(rosterKey), rawBytes).toBeNull();
    }

    const validNonRosterPayloads = [
      "{}",
      JSON.stringify({ pending: "configuration" }),
      JSON.stringify({ initId: rosterUuid, pending: "initialization" }),
    ];

    for (const rawBytes of validNonRosterPayloads) {
      const s = memoryStorage();
      s.setItem(legacyKey, rawBytes);
      expect(migrateLegacyClearanceRosterRecovery(s, sessionKey), rawBytes).toEqual({});
      expect(s.getItem(legacyKey), rawBytes).toBe(rawBytes);
      expect(s.getItem(rosterKey), rawBytes).toBeNull();
    }
  });
});

describe("student roster page title and SSR routes", () => {
  it("resolves /admin/settings/roster and /admin/clearance/setup pre-hydration fallback titles with parent: null (overridden by client usePageTitle)", () => {
    const rosterExpected = {
      title: "Student roster",
      parent: null,
    };
    expect(fallbackPageTitle("/admin/settings/roster")).toEqual(rosterExpected);
    expect(fallbackPageTitle("/admin/settings/roster/")).toEqual(rosterExpected);

    const setupExpected = {
      title: "Clearance setup",
      parent: null,
    };
    expect(fallbackPageTitle("/admin/clearance/setup")).toEqual(setupExpected);
    expect(fallbackPageTitle("/admin/clearance/setup/")).toEqual(setupExpected);
  });

  it("renders the roster tab for Settings users with the same connection and operator props", async () => {
    async function settingsRoster() {
      const page = await AdminSettingsPage({ searchParams: Promise.resolve({ tab: "roster" }) });
      return page.props.children[0].props;
    }

    mocks.clearanceSetupAvailable.mockReturnValue(false);
    const disconnected = await settingsRoster();
    expect(disconnected.initialTab).toBe("roster");
    const disconnectedHtml = renderToStaticMarkup(disconnected.rosterPanel);
    expect(disconnectedHtml).toContain("Student roster");
    expect(disconnectedHtml).toContain('href="/admin/settings"');
    expect(disconnectedHtml).toContain("Back to settings");
    expect(disconnectedHtml).toContain('href="/admin/settings?tab=accounts"');
    expect(disconnectedHtml).toMatch(/not connected|unavailable/i);
    expect(disconnectedHtml).not.toMatch(/loading roster/i);
    expect(disconnectedHtml).not.toContain('href="/admin/clearance/setup"');
    expect(disconnectedHtml).not.toContain("<h1");
    expect(mocks.hasRosterOperatorAccess).not.toHaveBeenCalled();

    // Connected Settings super-admin with active operator session + roster operator access
    mocks.clearanceSetupAvailable.mockReturnValue(true);
    const superConnectedHtml = renderToStaticMarkup((await settingsRoster()).rosterPanel);
    expect(superConnectedHtml).toContain("Student roster");
    expect(superConnectedHtml).toMatch(/loading roster/i);
    expect(superConnectedHtml).toContain('href="/admin/settings"');
    expect(superConnectedHtml).toContain('href="/admin/clearance/setup"');
    expect(superConnectedHtml).toContain("Open clearance setup");
    expect(superConnectedHtml).not.toContain("<h1");
    expect(mocks.hasRosterOperatorAccess).toHaveBeenCalledTimes(1);

    // Connected Settings editor (non-super-admin) with active operator session + roster operator access
    mocks.requireAdminSection.mockResolvedValue({
      isSuperAdmin: false,
      sections: ["dashboard", "settings"],
    });
    const editor = await settingsRoster();
    expect(editor.initialTab).toBe("roster");
    expect(editor.capabilities.canManageRoster).toBe(true);
    const panel = editor.rosterPanel as ReactElement<ComponentProps<typeof StudentRosterSection>>;
    expect(panel.type).toBe(StudentRosterSection);
    expect(panel.props).toEqual({
      connected: true,
      operatorAuthorized: true,
      canAccessSettings: true,
      clearanceFallbackHref: "/admin/clearance/setup",
      embedded: true,
    });
    const editorConnectedHtml = renderToStaticMarkup(panel);
    expect(editorConnectedHtml).toMatch(/loading roster/i);
    expect(editorConnectedHtml).toContain('href="/admin/settings"');
    expect(editorConnectedHtml).toContain('href="/admin/clearance/setup"');

    mocks.readClearanceOperatorSession.mockResolvedValueOnce({
      subject: "officer:00000000-0000-4000-8000-000000000073",
      officerEpoch: 1,
    });
    mocks.hasRosterOperatorAccess.mockResolvedValueOnce(false);
    const withoutGrant = await settingsRoster();
    expect(withoutGrant.initialTab).toBe("homepage");
    expect(withoutGrant.capabilities.canManageRoster).toBe(false);
    expect(withoutGrant.rosterPanel).toBeNull();

    mocks.readClearanceOperatorSession.mockResolvedValueOnce(null);
    expect((await settingsRoster()).rosterPanel).toBeNull();

    mocks.readClearanceOperatorSession.mockRejectedValueOnce(new ClearanceAccessError(503));
    expect((await settingsRoster()).rosterPanel).toBeNull();

    mocks.requireAdminSection.mockResolvedValue({ isSuperAdmin: true, sections: ["settings"] });
    mocks.readClearanceOperatorSession.mockRejectedValueOnce(new ClearanceAccessError(503));
    const unauthorized = renderToStaticMarkup((await settingsRoster()).rosterPanel);
    expect(unauthorized).toContain(
      "This account does not have access to manage the student roster for this term",
    );
    expect(unauthorized).toContain('href="/admin/settings"');
    expect(unauthorized).not.toContain('href="/admin/clearance/setup"');
    expect(unauthorized).not.toMatch(/loading roster/i);
  });

  it("renders the standalone roster for grant-holding operators without Settings and fails closed otherwise", async () => {
    // Grantless/revoked officer without "settings" section (hasRosterOperatorAccess -> false) fails closed (notFound)
    mocks.getAdminAccess.mockResolvedValueOnce({
      isSuperAdmin: false,
      sections: ["dashboard"],
    });
    mocks.readClearanceOperatorSession.mockResolvedValueOnce({
      subject: "officer:00000000-0000-4000-8000-000000000072",
      officerEpoch: 2,
    });
    mocks.hasRosterOperatorAccess.mockResolvedValueOnce(false);
    await expect(RosterPage()).rejects.toThrow("not-found");

    // Officer without "settings" section when desk release is OFF and hasRosterOperatorAccess -> true routes back to /admin/clearance/setup (never 404 /admin/clearance)
    const authorizedOfficerSession = {
      subject: "officer:00000000-0000-4000-8000-000000000072",
      officerEpoch: 2,
    };
    mocks.getAdminAccess.mockResolvedValueOnce({
      isSuperAdmin: false,
      sections: ["dashboard"],
    });
    mocks.readClearanceOperatorSession.mockResolvedValueOnce(authorizedOfficerSession);
    mocks.hasRosterOperatorAccess.mockResolvedValueOnce(true);
    const officerDeskOffHtml = renderToStaticMarkup(await RosterPage());
    expect(mocks.hasRosterOperatorAccess).toHaveBeenLastCalledWith(authorizedOfficerSession);
    expect(officerDeskOffHtml).toContain("Student roster");
    expect(officerDeskOffHtml).toMatch(/loading roster/i);
    expect(officerDeskOffHtml).toContain('href="/admin/clearance/setup"');
    expect(officerDeskOffHtml).toContain("Back to clearance setup");
    expect(officerDeskOffHtml).toContain("Open clearance setup");
    expect(officerDeskOffHtml).not.toContain('href="/admin/clearance"');
    expect(officerDeskOffHtml).not.toContain(">Back to clearance<");
    expect(officerDeskOffHtml).not.toContain(">Back to settings<");
    expect(officerDeskOffHtml).not.toContain("<h1");

    expect(mocks.hasClearanceOfficerAccess).toHaveBeenCalledTimes(1);
    mocks.requireAdminSection.mockRejectedValueOnce(Error("not-found"));
    await expect(
      AdminSettingsPage({ searchParams: Promise.resolve({ tab: "roster" }) }),
    ).rejects.toThrow("not-found");
    expect(mocks.requireAdminSection).toHaveBeenCalledWith("settings");

    // A roster operator with desk access links back to /admin/clearance.
    mocks.getAdminAccess.mockResolvedValueOnce({
      isSuperAdmin: false,
      sections: ["dashboard"],
    });
    mocks.hasClearanceOfficerAccess.mockResolvedValueOnce(true);
    mocks.readClearanceOperatorSession.mockResolvedValueOnce(authorizedOfficerSession);
    mocks.hasRosterOperatorAccess.mockResolvedValueOnce(true);
    const officerDeskOnHtml = renderToStaticMarkup(await RosterPage());
    expect(officerDeskOnHtml).toContain("Student roster");
    expect(officerDeskOnHtml).toMatch(/loading roster/i);
    expect(officerDeskOnHtml).toContain('href="/admin/clearance"');
    expect(officerDeskOnHtml).toContain("Back to clearance");
    expect(officerDeskOnHtml).toContain('href="/admin/clearance/setup"');
    expect(officerDeskOnHtml).toContain("Open clearance setup");
    expect(officerDeskOnHtml).not.toContain(">Back to clearance setup<");
    expect(officerDeskOnHtml).not.toContain(">Back to settings<");
    expect(officerDeskOnHtml).not.toContain("<h1");

    // Officer without "settings" section AND without an active operator session (or 503 session error) fails closed (notFound)
    mocks.getAdminAccess.mockResolvedValueOnce({
      isSuperAdmin: false,
      sections: ["dashboard"],
    });
    mocks.readClearanceOperatorSession.mockResolvedValueOnce(null);
    await expect(RosterPage()).rejects.toThrow("not-found");

    mocks.getAdminAccess.mockResolvedValueOnce({
      isSuperAdmin: false,
      sections: ["dashboard"],
    });
    mocks.readClearanceOperatorSession.mockRejectedValueOnce(new ClearanceAccessError(503));
    await expect(RosterPage()).rejects.toThrow("not-found");

    // Unauthenticated access redirects via getAdminAccess
    mocks.getAdminAccess.mockRejectedValueOnce(Error("redirect:/access"));
    mocks.readClearanceOperatorSession.mockClear();
    mocks.hasRosterOperatorAccess.mockClear();
    await expect(RosterPage()).rejects.toThrow("redirect:/access");
    expect(mocks.readClearanceOperatorSession).not.toHaveBeenCalled();
    expect(mocks.hasRosterOperatorAccess).not.toHaveBeenCalled();
  });

  it("redirects legacy roster visits to the Settings tab for both types of Settings user", async () => {
    await expect(RosterPage()).rejects.toThrow("redirect:/admin/settings?tab=roster");
    mocks.getAdminAccess.mockResolvedValueOnce({
      isSuperAdmin: false,
      sections: ["dashboard", "settings"],
    });
    await expect(RosterPage()).rejects.toThrow("redirect:/admin/settings?tab=roster");
    expect(mocks.readClearanceOperatorSession).not.toHaveBeenCalled();
  });

  it("renders ClearanceOperatorSetup SSR with h2 Set up clearance and link to /admin/settings/roster without inline roster import controls", () => {
    const html = renderToStaticMarkup(createElement(ClearanceOperatorSetup));
    expect(html).toContain('<h2 tabindex="-1">Set up clearance</h2>');
    expect(html).not.toContain("<h1");
    expect(html).toContain('href="/admin/settings/roster"');
    expect(html).not.toContain("2. Verify the roster");
    expect(html).not.toContain("Add student row");
    expect(html).not.toContain("Stage roster for review");
  });
});

describe.skipIf(!jsdomModule)("mounted student roster settings UI", () => {
  it("uploads Excel with split names and lets the operator adjust column mapping", async () => {
    const send = vi.fn(async () =>
      payload({
        termId: "term",
        templateId: "template",
        termLabel: "Synthetic term",
        roster: { revision: 0, identities: [], memberships: [] },
        pendingHandles: [],
      }),
    );
    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);
    const worksheet = [
      ["Student ID", "Alternate ID", "Last Name", "First Name"],
      ["26-001", "26-002", "Dela Cruz", "Juan"],
    ]
      .map(
        (cells) =>
          `<row>${cells.map((cell) => `<c t="inlineStr"><is><t>${cell}</t></is></c>`).join("")}</row>`,
      )
      .join("");
    const workbook = execFileSync(
      "python3",
      [
        "-c",
        [
          "import json, sys, zipfile",
          "with zipfile.ZipFile(sys.stdout.buffer, 'w', zipfile.ZIP_DEFLATED) as archive:",
          "    for path, text in json.load(sys.stdin).items(): archive.writestr(path, text)",
        ].join("\n"),
      ],
      {
        input: JSON.stringify({
          "[Content_Types].xml":
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
          "_rels/.rels":
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
          "xl/workbook.xml":
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>',
          "xl/_rels/workbook.xml.rels":
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
          "xl/worksheets/sheet1.xml": `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${worksheet}</sheetData></worksheet>`,
        }),
      },
    );
    await uploadRoster(container, "students.xlsx", workbook);
    expect(container.querySelector("table")?.textContent).toContain("Dela Cruz, Juan");
    const mapping = [...container.querySelectorAll("select")].find((select) =>
      select.closest("label")?.textContent?.trim().startsWith("Student ID column"),
    )!;
    await act(async () => {
      mapping.value = "1";
      mapping.dispatchEvent(new win.Event("change", { bubbles: true }));
    });
    await act(async () => button(container, "Load 1 student").click());
    expect(inputByLabel(rowFieldset(container, 1), "Student ID").value).toBe("26-002");
    expect(inputByLabel(rowFieldset(container, 1), "Name").value).toBe("Dela Cruz, Juan");
  });

  it("keeps the loaded batch through confirmation after selecting the next batch in a 2,001-row CSV", async () => {
    let pendingHandles: string[] = [];
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.action === "preview_roster") {
        return payload({ sourceDigest: stageDigest, unresolvedCount: 0, candidateCount: 2000 });
      }
      if (body.action === "stage_roster") {
        return payload({ status: "review", digest: stageDigest, confirmationAllowed: true });
      }
      if (body.action === "confirm_roster") {
        return payload({ status: "applied", receipt: { revision: 1, insertedMemberships: 2000 } });
      }
      if (body.action === "inspect_roster") {
        expect(body.handle).toBe(secondRosterUuid);
        pendingHandles = [];
        return payload({ status: "applied", receipt: { revision: 2, insertedMemberships: 1 } });
      }
      return payload({
        termId: "term",
        templateId: "template",
        termLabel: "Synthetic term",
        roster: { revision: 0, identities: [], memberships: [] },
        pendingHandles,
      });
    });
    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);
    const csv = [
      "Student ID,Name",
      ...Array.from({ length: 2001 }, (_, index) => `S-${index + 1},Student ${index + 1}`),
    ].join("\n");
    await uploadRoster(container, "students.csv", Buffer.from(csv));

    const batch = [...container.querySelectorAll("select")].find((select) =>
      select.closest("label")?.textContent?.startsWith("Import batch"),
    )!;
    expect([...batch.options].map((option) => option.textContent)).toEqual([
      "Batch 1 (rows 1–2,000)",
      "Batch 2 (row 2,001)",
    ]);
    await act(async () => button(container, "Load 2,000 students").click());
    expect(inputByLabel(rowFieldset(container, 1), "Student ID").value).toBe("S-1");
    expect(button(container, "Add student row").disabled).toBe(true);

    await act(async () => {
      batch.value = "1";
      batch.dispatchEvent(new win.Event("change", { bubbles: true }));
    });
    expect(batch.selectedOptions[0].textContent).toBe("Batch 2 (row 2,001)");
    expect(container.textContent).toContain("Loaded batch: Batch 1 (rows 1–2,000)");
    expect(inputByLabel(rowFieldset(container, 1), "Student ID").value).toBe("S-1");

    await act(async () => button(container, "Preview roster").click());
    await act(async () => button(container, "Stage roster for review").click());
    await act(async () => inputByLabel(container, "I reviewed the student list").click());
    await act(async () => button(container, "Confirm roster import").click());
    const requests = send.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    const preview = requests.find((request) => request.action === "preview_roster");
    const stage = requests.find((request) => request.action === "stage_roster");
    const confirmation = requests.find((request) => request.action === "confirm_roster");
    expect(preview.input.rows).toHaveLength(2000);
    expect(preview.input.rows.at(-1).studentId).toBe("S-2000");
    expect(stage.input.rows).toEqual(preview.input.rows);
    expect(confirmation).toMatchObject({ handle: stage.handle, digest: stageDigest });
    const receipt = container.querySelector('[aria-label="Applied roster import"]');
    expect(receipt?.textContent).toContain("Batch 1 (rows 1–2,000)");
    expect(receipt?.textContent).not.toContain("Batch 2");

    await act(async () => button(container, "Start another import").click());
    const loadSecond = button(container, "Load 1 student");
    loadSecond.focus();
    await act(async () => loadSecond.click());
    const status = container.querySelector('[aria-live="polite"][aria-atomic="true"]');
    expect(status?.textContent).toContain("Batch 2 (row 2,001)");
    expect(win.document.activeElement).toBe(loadSecond);
    expect(inputByLabel(rowFieldset(container, 1), "Student ID").value).toBe("S-2001");
    expect(button(container, "Add student row").disabled).toBe(false);

    await setInputValue(inputByLabel(rowFieldset(container, 1), "Name"), "Edited student");
    expect(container.textContent).not.toContain("Loaded batch:");
    await act(async () => loadSecond.click());
    expect(status?.textContent).toContain("Batch 2 (row 2,001)");
    await act(async () => button(container, "Add to current list").click());
    await act(async () => loadSecond.click());
    expect(inputByLabel(rowFieldset(container, 2), "Student ID").value).toBe("S-2001");
    expect(container.textContent).not.toContain("Loaded batch:");
    expect(status?.textContent).not.toContain("Batch 2");

    await act(async () => button(container, "Replace current list").click());
    await act(async () => loadSecond.click());
    expect(status?.textContent).toContain("Batch 2 (row 2,001)");
    pendingHandles = [secondRosterUuid];
    await act(async () => button(container, "Check saved roster").click());
    expect(button(container, "Preview roster").disabled).toBe(true);
    await act(async () => button(container, "Check original roster result").click());
    const recoveredReceipt = container.querySelector('[aria-label="Applied roster import"]');
    expect(recoveredReceipt?.textContent).toContain("Revision: 2");
    expect(recoveredReceipt?.textContent).not.toContain("File batch:");
  });

  it("loads 1,200 CSV rows, pages and searches, then fixes, stages and confirms the full list", async () => {
    const requests: string[] = [];
    let saved: { studentId: string; name: string }[] = [];
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      requests.push(body.action);
      if (body.action === "bootstrap" || body.action === "reload") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: {
            revision: saved.length ? 1 : 0,
            identities: saved,
            memberships: saved.map(({ studentId }) => ({ studentId, termId: "term" })),
          },
          pendingHandles: [],
        });
      }
      if (body.action === "preview_roster") {
        expect(body.input.rows).toHaveLength(1200);
        const rows = [...body.input.rows] as RosterImportRow[];
        if (body.input.resolutions.length) {
          expect(body.input.resolutions).toEqual([
            {
              action: "correct_id",
              row: 1200,
              studentId: "26-1200",
              reason: "Verified against enrollment",
              evidenceReference: "bulk.csv",
            },
          ]);
          rows[1199] = { ...rows[1199], studentId: "26-1200" };
        }
        const reviewed = previewRosterImport(rows);
        const unresolvedCount = reviewed.filter((row) => row.status === "needs_review").length;
        return payload({
          sourceDigest: stageDigest,
          reviewed,
          excludedRows: [],
          candidateCount: 1200 - unresolvedCount,
          unresolvedCount,
        });
      }
      if (body.action === "stage_roster") {
        expect(body.attestations).toHaveLength(1200);
        expect(body.attestations[1199]).toEqual({
          row: 1200,
          studentId: "26-1200",
          evidenceReference: "bulk.csv",
        });
        saved = body.input.rows.map((row: { studentId: string; name: string }, i: number) => ({
          ...row,
          studentId: i === 1199 ? "26-1200" : row.studentId,
        }));
        return payload({
          status: "review",
          handle: body.handle,
          digest: stageDigest,
          confirmationAllowed: true,
          rows: saved.map((row, i) => ({ ...row, sourceRow: i + 1 })),
        });
      }
      if (body.action === "confirm_roster") {
        expect(body).toMatchObject({
          reviewedExactIds: true,
          confirmedImport: true,
          digest: stageDigest,
        });
        return payload({
          status: "applied",
          receipt: { revision: 1, insertedIdentities: 1200, insertedMemberships: 1200 },
        });
      }
      throw new Error(`Unexpected action: ${body.action}`);
    });
    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);
    const csv = [
      "Student ID,Name",
      ...Array.from(
        { length: 1200 },
        (_, i) => `${i === 1199 ? "bad id" : `26-${i + 1}`},Student ${i + 1}`,
      ),
    ].join("\n");
    await uploadRoster(container, "bulk.csv", Buffer.from(csv));
    await act(async () => button(container, "Load 1,200 students").click());
    expect(container.textContent).toContain("Page 1 of 24");
    await act(async () => button(container, "Next page").click());
    expect(inputByLabel(rowFieldset(container, 51), "Name").value).toBe("Student 51");
    const search = inputByLabel(container, "Search loaded rows");
    await setInputValue(search, "Student 1199");
    expect(inputByLabel(rowFieldset(container, 1199), "Name").value).toBe("Student 1199");
    await act(async () => button(container, "Preview roster").click());
    expect(search.value).toBe("");
    expect(button(container, "Needs review (1)").getAttribute("aria-pressed")).toBe("true");
    const flagged = rowFieldset(container, 1200);
    await setInputValue(inputByLabel(flagged, "Corrected student ID"), "26-1200");
    await setInputValue(
      inputByLabel(flagged, "Reason (for correction or exclusion)"),
      "Verified against enrollment",
    );
    await act(async () => button(container, "Preview roster corrections").click());
    expect(button(container, "All (1,200)").getAttribute("aria-pressed")).toBe("true");
    await act(async () => button(container, "Stage roster for review").click());
    await setInputValue(inputByLabel(container, "Search staged rows"), "26-1200");
    expect(container.textContent).toContain("Row 1200: Student 1200 · 26-1200");
    await act(async () =>
      inputByLabel(
        container,
        "I reviewed the student list and confirm importing these rows",
      ).click(),
    );
    await act(async () => button(container, "Confirm roster import").click());
    expect(container.textContent).toContain("Verified students: 1,200");
    const savedList = [...container.querySelectorAll("details")].find((details) =>
      details.querySelector("summary")?.textContent?.includes("Verified students (1,200)"),
    )!;
    await act(async () => savedList.querySelector("summary")!.click());
    expect(savedList.open).toBe(true);
    await act(async () => button(savedList, "Next").click());
    expect(savedList.textContent).toContain("26-51 · Student 51");
    await setInputValue(inputByLabel(savedList, "Search saved students"), "26-1200");
    expect(savedList.textContent).toContain("26-1200 · Student 1200");
    expect(requests).toEqual([
      "bootstrap",
      "preview_roster",
      "preview_roster",
      "stage_roster",
      "confirm_roster",
      "reload",
    ]);
  });

  it("displays term, revision, and verified students, and completes preview -> stage -> inspect -> confirm -> reload", async () => {
    const requests: Array<{ action: string; body: Record<string, unknown> }> = [];
    let stagedHandle = "";

    const send = vi.fn(async (url: unknown, init?: RequestInit) => {
      expect(url).toBe("/api/admin/settings/roster");
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const action = String(body.action);
      requests.push({ action, body });

      if (action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "AY 2026-2027 · 1st Sem",
          roster: {
            revision: 3,
            identities: [{ studentId: "26-0001", name: "Existing Student" }],
            memberships: [{ termId: "term", studentId: "26-0001" }],
          },
          pendingHandles: [],
        });
      }
      if (action === "preview_roster") {
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "c".repeat(64),
          directoryRevision: "3",
          unresolvedCount: 0,
          candidateCount: 1,
        });
      }
      if (action === "stage_roster") {
        stagedHandle = String(body.handle);
        return payload({
          status: "review",
          handle: stagedHandle,
          digest: stageDigest,
          expiresAt: "2026-11-19T00:00:00.000Z",
          rows: [{ sourceRow: 1, studentId: "26-0002", name: "Synthetic Two" }],
          newIdentities: 1,
          newMemberships: 1,
          confirmationAllowed: true,
        });
      }
      if (action === "inspect_roster") {
        expect(body.handle).toBe(stagedHandle);
        return payload({
          status: "review",
          handle: stagedHandle,
          digest: stageDigest,
          expiresAt: "2026-11-19T00:00:00.000Z",
          rows: [{ sourceRow: 1, studentId: "26-0002", name: "Synthetic Two" }],
          newIdentities: 1,
          newMemberships: 1,
          confirmationAllowed: true,
        });
      }
      if (action === "confirm_roster") {
        expect(body).toMatchObject({
          handle: stagedHandle,
          digest: stageDigest,
          reviewedExactIds: true,
          confirmedImport: true,
        });
        return payload({
          status: "applied",
          handle: stagedHandle,
          receipt: {
            status: "applied",
            requestId: "00000000-0000-4000-8000-000000000099",
            planId: "00000000-0000-4000-8000-000000000098",
            digest: stageDigest,
            revision: 4,
            insertedIdentities: 1,
            insertedMemberships: 1,
            historicalReceipt: true,
          },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
      }
      if (action === "reload") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "AY 2026-2027 · 1st Sem",
          roster: {
            revision: 4,
            identities: [
              { studentId: "26-0001", name: "Existing Student" },
              { studentId: "26-0002", name: "Synthetic Two" },
            ],
            memberships: [
              { termId: "term", studentId: "26-0001" },
              { termId: "term", studentId: "26-0002" },
            ],
          },
          pendingHandles: [],
        });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    expect(container.textContent).toContain("AY 2026-2027 · 1st Sem");
    expect(container.textContent).toContain("Roster revision: 3");
    expect(container.textContent).toContain("Verified students: 1");
    expect(container.textContent).toContain("26-0001 · Existing Student");

    await setInputValue(inputByLabel(container, "Name"), "Synthetic Two");
    await setInputValue(inputByLabel(container, "Student ID"), "26-0002");
    await setInputValue(
      inputByLabel(container, "Source note (optional)"),
      "Registrar enrollment list p.2",
    );

    await act(async () => button(container, "Preview roster").click());
    expect(container.textContent).toContain("1 student ready; 0 needing review.");
    expect(button(container, "Stage roster for review").disabled).toBe(false);

    await act(async () => button(container, "Stage roster for review").click());
    expect(stagedHandle).toMatch(/^[a-f0-9-]{36}$/);
    expect(container.textContent).toContain("Status: review");
    expect(container.textContent).toContain("Row 1: Synthetic Two · 26-0002");
    expect(button(container, "Confirm roster import").disabled).toBe(true);

    await act(async () => button(container, "Check original roster result").click());
    expect(container.textContent).toContain("Staged list is ready");

    const confirmCheckbox = inputByLabel(
      container,
      "I reviewed the student list and confirm importing these rows",
    );
    await act(async () => confirmCheckbox.click());
    expect(button(container, "Confirm roster import").disabled).toBe(false);

    await act(async () => button(container, "Confirm roster import").click());

    expect(requests.map((r) => r.action)).toEqual([
      "bootstrap",
      "preview_roster",
      "stage_roster",
      "inspect_roster",
      "confirm_roster",
      "reload",
    ]);
    expect(container.textContent).toContain("Roster revision: 4");
    expect(container.textContent).toContain("Verified students: 2");
    expect(container.textContent).toContain("26-0002 · Synthetic Two");
    expect(JSON.parse(win.sessionStorage.getItem(`fte-roster-setup:${sessionKey}`)!)).toEqual({});
  });

  it.each(["fetch", "JSON body"])(
    "expires stalled stage_roster %s after 15 seconds, locks mutations, retains recovery key, and recovers via inspect_roster without replay",
    async (blockedPhase) => {
      let settleLate!: () => void;
      let stageCalls = 0;

      const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const action = String(body.action);
        if (action === "bootstrap") {
          return payload({
            termId: "term",
            templateId: "template",
            termLabel: "Synthetic term",
            roster: { revision: 1, identities: [], memberships: [] },
            pendingHandles: [],
          });
        }
        if (action === "preview_roster") {
          return payload({
            mode: "preview_only",
            termId: "term",
            sourceDigest: "c".repeat(64),
            directoryRevision: "1",
            unresolvedCount: 0,
            candidateCount: 1,
          });
        }
        if (action === "stage_roster") {
          stageCalls++;
          const handle = String(body.handle);
          const lateResult = {
            status: "review",
            handle,
            digest: stageDigest,
            rows: [{ sourceRow: 1, studentId: "26-0010", name: "Synthetic Stalled" }],
            confirmationAllowed: true,
          };
          if (blockedPhase === "fetch") {
            return new Promise<Response>((resolve) => {
              settleLate = () => resolve(payload(lateResult));
            });
          }
          return {
            ok: true,
            json: () =>
              new Promise((resolve) => {
                settleLate = () => resolve({ sessionKey, result: lateResult });
              }),
          } as Response;
        }
        if (action === "inspect_roster") {
          return payload({
            status: "review",
            handle: body.handle,
            digest: stageDigest,
            rows: [{ sourceRow: 1, studentId: "26-0010", name: "Synthetic Stalled" }],
            confirmationAllowed: true,
          });
        }
        throw Error(`Unexpected synthetic action: ${action}`);
      });

      const win = await mountInJsdom(send);
      const container = await renderMounted(createElement(StudentRosterSection), win);

      await setInputValue(inputByLabel(container, "Name"), "Synthetic Stalled");
      await setInputValue(inputByLabel(container, "Student ID"), "26-0010");
      await setInputValue(inputByLabel(container, "Source note (optional)"), "Registrar page 10");

      await act(async () => button(container, "Preview roster").click());

      vi.useFakeTimers();
      await act(async () => button(container, "Stage roster for review").click());

      const stored = JSON.parse(win.sessionStorage.getItem(`fte-roster-setup:${sessionKey}`)!);
      expect(stored.pending).toBe("roster");
      expect(stored.rosterHandle).toMatch(/^[a-f0-9-]{36}$/);

      await act(async () => vi.advanceTimersByTime(15_001));

      expect(send).toHaveBeenCalledTimes(3);
      expect(send.mock.calls[2][1]?.signal?.aborted).toBe(true);
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(JSON.parse(win.sessionStorage.getItem(`fte-roster-setup:${sessionKey}`)!)).toEqual(
        stored,
      );

      const rowsFieldset = container.querySelector("fieldset") as HTMLFieldSetElement;
      expect(rowsFieldset.disabled).toBe(true);
      expect(button(container, "Preview roster corrections").disabled).toBe(true);
      expect(button(container, "Stage roster for review").disabled).toBe(true);
      expect(button(container, "Check original roster result").disabled).toBe(false);

      await act(async () => button(container, "Check original roster result").click());

      expect(JSON.parse(String(send.mock.calls[3][1]?.body))).toMatchObject({
        action: "inspect_roster",
        sessionKey,
        handle: stored.rosterHandle,
      });
      expect(container.textContent).toContain("Row 1: Synthetic Stalled · 26-0010");
      expect(
        inputByLabel(container, "I reviewed the student list and confirm importing these rows")
          .disabled,
      ).toBe(false);

      await act(async () => settleLate());
      expect(stageCalls).toBe(1);
      expect(
        send.mock.calls.filter(
          ([, init]) => JSON.parse(String(init?.body)).action === "stage_roster",
        ),
      ).toHaveLength(1);
    },
  );

  it("does not lock ClearanceOperatorSetup when legacy storage has only { rosterHandle, pending: 'roster' }, while still locking when initId is also unconfirmed", async () => {
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { action } = JSON.parse(String(init?.body));
      if (action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          configuration: {
            versions: [],
            approvals: [],
            active: { revision: 1, digest: "b".repeat(64) },
            audit: [],
          },
        });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    win.sessionStorage.setItem(
      `fte-clearance-setup:${sessionKey}`,
      JSON.stringify({ rosterHandle: rosterUuid, pending: "roster" }),
    );
    const container = await renderMounted(createElement(ClearanceOperatorSetup), win);

    const rosterLink = container.querySelector('a[href="/admin/settings/roster"]');
    expect(rosterLink).not.toBeNull();
    expect(container.textContent).not.toContain("2. Verify the roster");
    expect(container.textContent).not.toContain("Add student row");
    expect(container.textContent).not.toContain("Stage roster for review");
    expect(container.textContent).not.toContain("editing is locked");
    expect(container.textContent).toContain(
      "A student roster import from an earlier session is still waiting.",
    );

    const configFieldset = container.querySelector("fieldset") as HTMLFieldSetElement;
    expect(configFieldset.disabled).toBe(false);
    expect(button(container, "Preview students").disabled).toBe(false);

    // If an unconfirmed initId is ALSO present alongside legacy rosterHandle, initialization safety lock stays active
    await act(async () => root?.unmount());
    root = undefined;
    win.sessionStorage.setItem(
      `fte-clearance-setup:${sessionKey}`,
      JSON.stringify({ rosterHandle: rosterUuid, initId: initUuid, pending: "roster" }),
    );
    const lockedContainer = await renderMounted(createElement(ClearanceOperatorSetup), win);
    expect(lockedContainer.textContent).toContain("editing is locked");
    expect(button(lockedContainer, "Check if the last create finished").disabled).toBe(false);
  });

  it("migrates legacy { rosterHandle, initId, pending: 'roster' } in StudentRosterSection, preserves initId, and completes original pending import", async () => {
    const actions: string[] = [];
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const action = String(body.action);
      actions.push(action);

      if (action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: [],
        });
      }
      if (action === "inspect_roster") {
        expect(body.handle).toBe(rosterUuid);
        return payload({
          status: "review",
          handle: rosterUuid,
          digest: stageDigest,
          rows: [{ sourceRow: 1, studentId: "26-0099", name: "Legacy Pending Student" }],
          confirmationAllowed: true,
        });
      }
      if (action === "confirm_roster") {
        expect(body).toMatchObject({
          handle: rosterUuid,
          digest: stageDigest,
          reviewedExactIds: true,
          confirmedImport: true,
        });
        return payload({
          status: "applied",
          handle: rosterUuid,
          receipt: {
            status: "applied",
            requestId: "00000000-0000-4000-8000-000000000095",
            planId: "00000000-0000-4000-8000-000000000094",
            digest: stageDigest,
            revision: 2,
            insertedIdentities: 1,
            insertedMemberships: 1,
            historicalReceipt: true,
          },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
      }
      if (action === "reload") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: {
            revision: 2,
            identities: [{ studentId: "26-0099", name: "Legacy Pending Student" }],
            memberships: [{ termId: "term", studentId: "26-0099" }],
          },
          pendingHandles: [],
        });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    const legacyKey = `fte-clearance-setup:${sessionKey}`;
    const rosterKey = `fte-roster-setup:${sessionKey}`;
    win.sessionStorage.setItem(
      legacyKey,
      JSON.stringify({ rosterHandle: rosterUuid, initId: initUuid, pending: "roster" }),
    );
    const container = await renderMounted(createElement(StudentRosterSection), win);

    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });
    const legacyAfterMigration = JSON.parse(win.sessionStorage.getItem(legacyKey)!);
    expect(legacyAfterMigration.initId).toBe(initUuid);
    expect(legacyAfterMigration.rosterHandle).toBeUndefined();
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(button(container, "Check original roster result").disabled).toBe(false);

    await act(async () => button(container, "Check original roster result").click());
    expect(container.textContent).toContain("Row 1: Legacy Pending Student · 26-0099");

    await act(async () =>
      inputByLabel(
        container,
        "I reviewed the student list and confirm importing these rows",
      ).click(),
    );
    await act(async () => button(container, "Confirm roster import").click());

    expect(actions).toEqual(["bootstrap", "inspect_roster", "confirm_roster", "reload"]);
    expect(container.textContent).toContain("Roster revision: 2");
    expect(container.textContent).toContain("Verified students: 1");
    expect(container.textContent).toContain("26-0099 · Legacy Pending Student");
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({});
    expect(JSON.parse(win.sessionStorage.getItem(legacyKey)!).initId).toBe(initUuid);
  });

  it("adopts pendingHandles[0] from bootstrap when storage has no handle, and makes no requests when disconnected", async () => {
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: [secondRosterUuid],
        });
      }
      if (body.action === "inspect_roster") {
        expect(body.handle).toBe(secondRosterUuid);
        return payload({
          status: "review",
          handle: secondRosterUuid,
          digest: stageDigest,
          rows: [{ sourceRow: 1, studentId: "26-0050", name: "Adopted Student" }],
          confirmationAllowed: true,
        });
      }
      throw Error(`Unexpected action: ${String(body.action)}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    expect(JSON.parse(win.sessionStorage.getItem(`fte-roster-setup:${sessionKey}`)!)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
    });
    expect(button(container, "Check original roster result").disabled).toBe(false);
    await act(async () => button(container, "Check original roster result").click());
    expect(container.textContent).toContain("Row 1: Adopted Student · 26-0050");

    await act(async () => root?.unmount());
    root = undefined;
    send.mockClear();
    const disconnected = await renderMounted(
      createElement(StudentRosterSection, { connected: false }),
      win,
    );
    expect(send).not.toHaveBeenCalled();
    expect(disconnected.textContent).toContain("Student roster management is not connected yet");
    expect(disconnected.textContent).toContain("SSC system administrator");
    expect(disconnected.textContent).not.toMatch(/CLEARANCE_SETUP_(?:ENABLED|SCOPE)/);
  });

  it("allows unlocking source rows from preview and dismissing an authoritatively expired staged draft", async () => {
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: [rosterUuid],
        });
      }
      if (body.action === "inspect_roster") {
        return payload({ status: "expired", automaticRetryAllowed: false });
      }
      if (body.action === "preview_roster") {
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "e".repeat(64),
          directoryRevision: "1",
          unresolvedCount: 1,
          candidateCount: 0,
        });
      }
      throw Error(`Unexpected action: ${String(body.action)}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    await act(async () => button(container, "Check original roster result").click());
    expect(container.textContent).toContain("expired and was not imported");
    await act(async () => button(container, "Dismiss expired draft").click());
    expect(JSON.parse(win.sessionStorage.getItem(`fte-roster-setup:${sessionKey}`)!)).toEqual({
      dismissedHandles: [rosterUuid],
    });
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(false);

    await setInputValue(inputByLabel(container, "Student ID"), "26-0088");
    await act(async () => button(container, "Preview roster").click());
    expect(inputByLabel(container, "Name").disabled).toBe(true);
    await act(async () => button(container, "Edit source rows").click());
    expect(inputByLabel(container, "Name").disabled).toBe(false);
  });

  it("respects operatorAuthorized=false without calling bootstrap and sets breadcrumb parents for settings vs clearance fallback routes", async () => {
    const send = vi.fn(async () =>
      payload({
        termId: "term",
        templateId: "template",
        termLabel: "Synthetic term",
        roster: { revision: 1, identities: [], memberships: [] },
        pendingHandles: [],
      }),
    );
    const win = await mountInJsdom(send);

    const unauthorized = await renderMounted(
      createElement(
        PageTitleProvider,
        null,
        createElement(TitleProbe),
        createElement(StudentRosterSection, {
          connected: true,
          operatorAuthorized: false,
          canAccessSettings: true,
        }),
      ),
      win,
    );
    expect(send).not.toHaveBeenCalled();
    expect(unauthorized.textContent).toContain(
      "This account does not have access to manage the student roster for this term",
    );
    expect(unauthorized.querySelector('a[href="/admin/clearance/setup"]')).toBeNull();
    expect(unauthorized.querySelector('a[href="/admin/settings"]')?.textContent).toBe(
      "Back to settings",
    );
    expect(unauthorized.querySelector('[data-testid="page-title"]')?.textContent).toBe(
      "Student roster|Settings|/admin/settings",
    );

    await act(async () => root?.unmount());
    root = undefined;
    const defaultOfficerFallback = await renderMounted(
      createElement(
        PageTitleProvider,
        null,
        createElement(TitleProbe),
        createElement(StudentRosterSection, {
          connected: true,
          operatorAuthorized: true,
          canAccessSettings: false,
        }),
      ),
      win,
    );
    expect(send).toHaveBeenCalledTimes(1);
    const fallbackBackLink = defaultOfficerFallback.querySelectorAll(
      'a[href="/admin/clearance/setup"]',
    );
    expect([...fallbackBackLink].some((a) => a.textContent === "Back to clearance setup")).toBe(
      true,
    );
    expect([...fallbackBackLink].some((a) => a.textContent === "Open clearance setup")).toBe(true);
    expect(defaultOfficerFallback.querySelector('[data-testid="page-title"]')?.textContent).toBe(
      "Student roster|Clearance setup|/admin/clearance/setup",
    );

    await act(async () => root?.unmount());
    root = undefined;
    const deskOfficerFallback = await renderMounted(
      createElement(
        PageTitleProvider,
        null,
        createElement(TitleProbe),
        createElement(StudentRosterSection, {
          connected: true,
          operatorAuthorized: true,
          canAccessSettings: false,
          clearanceFallbackHref: "/admin/clearance",
        }),
      ),
      win,
    );
    expect(deskOfficerFallback.querySelector('a[href="/admin/clearance"]')?.textContent).toBe(
      "Back to clearance",
    );
    expect(deskOfficerFallback.querySelector('a[href="/admin/clearance/setup"]')?.textContent).toBe(
      "Open clearance setup",
    );
    expect(deskOfficerFallback.querySelector('[data-testid="page-title"]')?.textContent).toBe(
      "Student roster|Clearance|/admin/clearance",
    );
  });

  it("supports Add/Remove row, clears stale correction/exclude/reason on Edit source rows, and normalizes studentId/correction/evidence in stage_roster attestations", async () => {
    const previewInputs: Array<Record<string, unknown>> = [];
    let stagedPayload: Record<string, unknown> | undefined;

    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: [],
        });
      }
      if (body.action === "preview_roster") {
        const input = body.input as Record<string, unknown>;
        previewInputs.push(input);
        const rows = input.rows as Array<{ studentId?: string; name?: string }>;
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "c".repeat(64),
          directoryRevision: "1",
          reviewed: rows.map((r, i) => ({
            row: i + 1,
            input: r,
            normalizedId: String(r.studentId ?? "")
              .trim()
              .toUpperCase(),
            status: "new_id_candidate",
            problems: [],
          })),
          excludedRows: [],
          unresolvedCount: 0,
          candidateCount: rows.length,
        });
      }
      if (body.action === "stage_roster") {
        stagedPayload = body;
        return payload({
          status: "review",
          handle: body.handle,
          digest: stageDigest,
          expiresAt: "2026-11-19T00:00:00.000Z",
          rows: [
            { sourceRow: 1, studentId: "26-0001", name: "Student One" },
            { sourceRow: 2, studentId: "S-2", name: "Student Two" },
            { sourceRow: 3, studentId: "26-0003", name: "Student Three" },
          ],
          newIdentities: 3,
          newMemberships: 3,
          confirmationAllowed: true,
        });
      }
      throw Error(`Unexpected action: ${String(body.action)}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    // Only 1 row initially: Remove row is hidden
    expect(maybeButton(container, "Remove row")).toBeUndefined();

    await act(async () => button(container, "Add student row").click());
    await act(async () => button(container, "Add student row").click());
    expect(
      [...container.querySelectorAll("button")].filter(
        (el) => el.textContent?.trim() === "Remove row",
      ),
    ).toHaveLength(3);

    const r1 = rowFieldset(container, 1);
    await setInputValue(inputByLabel(r1, "Name"), "Student One");
    await setInputValue(inputByLabel(r1, "Student ID"), " 26-0001 ");
    await setInputValue(inputByLabel(container, "Source note (optional)"), " Registrar p.1 ");

    const r2 = rowFieldset(container, 2);
    await setInputValue(inputByLabel(r2, "Name"), "Student Two");
    await setInputValue(inputByLabel(r2, "Student ID"), "s-2");

    const r3 = rowFieldset(container, 3);
    await setInputValue(inputByLabel(r3, "Name"), "Temp Student");
    await setInputValue(inputByLabel(r3, "Student ID"), "temp-9");

    // Remove the temporary row
    await act(async () => button(r3, "Remove row").click());
    expect(
      [...container.querySelectorAll("button")].filter(
        (el) => el.textContent?.trim() === "Remove row",
      ),
    ).toHaveLength(2);

    // Preview hides Remove row and unlocks resolution fields
    await act(async () => button(container, "Preview roster").click());
    expect(maybeButton(container, "Remove row")).toBeUndefined();

    await setInputValue(inputByLabel(rowFieldset(container, 1), "Corrected student ID"), "26-0099");
    await act(async () => inputByLabel(rowFieldset(container, 2), "Exclude this row").click());
    await setInputValue(
      inputByLabel(rowFieldset(container, 2), "Reason (for correction or exclusion)"),
      "Duplicate row",
    );

    // Edit source rows resets correction/exclude/reason on all rows and clears preview
    await act(async () => button(container, "Edit source rows").click());
    expect(maybeButton(container, "Edit source rows")).toBeUndefined();
    expect(
      [...container.querySelectorAll("button")].filter(
        (el) => el.textContent?.trim() === "Remove row",
      ),
    ).toHaveLength(2);

    // Add a 3rd row that uses a whitespace/lowercase correction, then preview cleanly
    await act(async () => button(container, "Add student row").click());
    const r3New = rowFieldset(container, 3);
    await setInputValue(inputByLabel(r3New, "Name"), "Student Three");
    await setInputValue(inputByLabel(r3New, "Student ID"), "bad-3");

    await act(async () => button(container, "Preview roster").click());
    expect(previewInputs[1].resolutions).toEqual([]);
    expect(inputByLabel(rowFieldset(container, 1), "Corrected student ID").value).toBe("");
    expect(inputByLabel(rowFieldset(container, 2), "Exclude this row").checked).toBe(false);
    expect(
      inputByLabel(rowFieldset(container, 2), "Reason (for correction or exclusion)").value,
    ).toBe("");

    await setInputValue(
      inputByLabel(rowFieldset(container, 3), "Corrected student ID"),
      " 26-0003 ",
    );
    await setInputValue(
      inputByLabel(rowFieldset(container, 3), "Reason (for correction or exclusion)"),
      "Corrected typo",
    );
    await act(async () => button(container, "Preview roster corrections").click());

    await act(async () => button(container, "Stage roster for review").click());
    expect(stagedPayload?.attestations).toEqual([
      { row: 1, studentId: "26-0001", evidenceReference: "Registrar p.1" },
      { row: 2, studentId: "S-2", evidenceReference: "Registrar p.1" },
      { row: 3, studentId: "26-0003", evidenceReference: "Registrar p.1" },
    ]);
  });

  it("renders per-row preview.reviewed problems, requires Preview roster corrections after post-preview edits, and keeps Stage disabled on missing reason or all-excluded rows", async () => {
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 2, identities: [], memberships: [] },
          pendingHandles: [],
        });
      }
      if (body.action === "preview_roster") {
        const input = body.input as {
          rows: Array<{ name?: string; studentId?: string }>;
          resolutions: Array<{ row: number; action: string; studentId?: string }>;
        };
        if (input.rows.length === 4) {
          return payload({
            mode: "preview_only",
            termId: "term",
            sourceDigest: "c".repeat(64),
            directoryRevision: "2",
            reviewed: [
              {
                row: 1,
                input: input.rows[0],
                normalizedId: null,
                status: "needs_review",
                problems: ["missing_id"],
              },
              {
                row: 2,
                input: input.rows[1],
                normalizedId: "26-0002",
                status: "needs_review",
                problems: ["duplicate_import_id"],
              },
              {
                row: 3,
                input: input.rows[2],
                normalizedId: "26-0003",
                status: "needs_review",
                problems: ["name_conflict"],
              },
              {
                row: 4,
                input: input.rows[3],
                normalizedId: "26.0004",
                status: "needs_review",
                problems: ["payment_id_incompatible"],
              },
            ],
            excludedRows: [],
            unresolvedCount: 4,
            candidateCount: 0,
          });
        }
        const excluded = input.resolutions.some((r) => r.action === "exclude");
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "c".repeat(64),
          directoryRevision: "2",
          reviewed: excluded
            ? []
            : [
                {
                  row: 1,
                  input: input.rows[0],
                  normalizedId: "26-0002",
                  status: "new_id_candidate",
                  problems: [],
                },
              ],
          excludedRows: excluded ? [1] : [],
          unresolvedCount: 0,
          candidateCount: excluded ? 0 : 1,
        });
      }
      throw Error(`Unexpected action: ${String(body.action)}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    // 4-row preview showing all problem types
    for (let i = 0; i < 3; i++) {
      await act(async () => button(container, "Add student row").click());
    }
    await setInputValue(inputByLabel(rowFieldset(container, 1), "Name"), "Missing Id");
    await setInputValue(inputByLabel(rowFieldset(container, 2), "Name"), "Dup One");
    await setInputValue(inputByLabel(rowFieldset(container, 2), "Student ID"), "26-0002");
    await setInputValue(inputByLabel(rowFieldset(container, 3), "Name"), "Conflict Name");
    await setInputValue(inputByLabel(rowFieldset(container, 3), "Student ID"), "26-0003");
    await setInputValue(inputByLabel(rowFieldset(container, 4), "Name"), "Compat Check");
    await setInputValue(inputByLabel(rowFieldset(container, 4), "Student ID"), "26.0004");

    await act(async () => button(container, "Preview roster").click());

    const problemPatterns: Record<number, RegExp> = {
      1: /missing_id|missing(?: student)? id/i,
      2: /duplicate_import_id|duplicate(?: import| student)? id/i,
      3: /Name differs from the saved student record/i,
      4: /Use only letters, numbers, or dashes/i,
    };
    for (const [rowNum, pattern] of Object.entries(problemPatterns)) {
      expect(container.textContent).toMatch(pattern);
      const fs = rowFieldset(container, Number(rowNum));
      if (Object.values(problemPatterns).some((re) => re.test(fs.textContent ?? ""))) {
        expect(fs.textContent).toMatch(pattern);
      }
    }
    expect(button(container, "Stage roster for review").disabled).toBe(true);

    // Reset to a single valid row to test dirty correction / validation gates / all-excluded
    await act(async () => button(container, "Edit source rows").click());
    for (let i = 4; i >= 2; i--) {
      await act(async () => button(rowFieldset(container, i), "Remove row").click());
    }
    const r1 = rowFieldset(container, 1);
    await setInputValue(inputByLabel(r1, "Name"), "Student A");
    await setInputValue(inputByLabel(r1, "Student ID"), "26-0001");
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Registrar p.1");

    await act(async () => button(container, "Preview roster").click());
    expect(button(container, "Stage roster for review").disabled).toBe(false);

    // Post-preview edit of correction + reason marks preview dirty and disables Stage
    await setInputValue(inputByLabel(rowFieldset(container, 1), "Corrected student ID"), "26-0002");
    await setInputValue(
      inputByLabel(rowFieldset(container, 1), "Reason (for correction or exclusion)"),
      "Registrar correction",
    );
    expect(button(container, "Stage roster for review").disabled).toBe(true);

    // Re-previewing corrections enables Stage
    await act(async () => button(container, "Preview roster corrections").click());
    expect(button(container, "Stage roster for review").disabled).toBe(false);

    // Whitespace-only reason on corrected row disables Stage
    await setInputValue(
      inputByLabel(rowFieldset(container, 1), "Reason (for correction or exclusion)"),
      "   ",
    );
    expect(button(container, "Stage roster for review").disabled).toBe(true);
    await setInputValue(
      inputByLabel(rowFieldset(container, 1), "Reason (for correction or exclusion)"),
      "Registrar correction",
    );
    await act(async () => button(container, "Preview roster corrections").click());
    expect(button(container, "Stage roster for review").disabled).toBe(false);

    // Source note edit post-preview marks previewDirty and disables Stage until Preview roster corrections
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Registrar p.2");
    expect(button(container, "Stage roster for review").disabled).toBe(true);
    expect(container.textContent).toContain(
      "Click Preview roster corrections to apply your edits.",
    );
    await act(async () => button(container, "Preview roster corrections").click());
    expect(button(container, "Stage roster for review").disabled).toBe(false);

    // Blank source note can be staged after re-preview
    await setInputValue(inputByLabel(container, "Source note (optional)"), "   ");
    expect(button(container, "Stage roster for review").disabled).toBe(true);
    await act(async () => button(container, "Preview roster corrections").click());
    expect(button(container, "Stage roster for review").disabled).toBe(false);
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Registrar p.1");
    await act(async () => button(container, "Preview roster corrections").click());

    // Checking Exclude immediately clears and disables Corrected student ID
    const correctionInput = inputByLabel(rowFieldset(container, 1), "Corrected student ID");
    expect(correctionInput.value).toBe("26-0002");
    expect(correctionInput.disabled).toBe(false);
    await act(async () => inputByLabel(rowFieldset(container, 1), "Exclude this row").click());
    expect(correctionInput.value).toBe("");
    expect(correctionInput.disabled).toBe(true);
    expect(button(container, "Stage roster for review").disabled).toBe(true);
    await act(async () => button(container, "Preview roster corrections").click());
    expect(container.textContent).toContain("0 students ready; 0 needing review.");
    expect(button(container, "Stage roster for review").disabled).toBe(true);
  });

  it("resets row correction/exclude/reason on HTTP 409 from preview_roster or stage_roster so immediate Preview roster sends resolutions: [] without looping", async () => {
    const previewInputs: Array<{
      rows: unknown[];
      resolutions: unknown[];
      expectedSourceDigest?: string;
    }> = [];
    let previewCall = 0;
    let stageCall = 0;

    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: [],
        });
      }
      if (body.action === "preview_roster") {
        previewCall++;
        const input = body.input as {
          rows: Array<{ name?: string; studentId?: string }>;
          resolutions: unknown[];
          expectedSourceDigest?: string;
        };
        previewInputs.push(input);
        if (previewCall === 2) {
          return new Response(
            JSON.stringify({
              error: "Roster source or directory changed. Preview again before staging.",
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: `${previewCall}`.repeat(64),
          directoryRevision: String(previewCall),
          reviewed: [
            {
              row: 1,
              input: input.rows[0],
              normalizedId: "26-0041",
              status: "new_id_candidate",
              problems: [],
            },
          ],
          excludedRows: input.resolutions.length ? [2] : [],
          unresolvedCount: 0,
          candidateCount: 1,
        });
      }
      if (body.action === "stage_roster") {
        stageCall++;
        if (stageCall === 1) {
          return new Response(
            JSON.stringify({
              error: "Roster source or directory changed. Preview again before staging.",
            }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          );
        }
        return payload({
          status: "review",
          handle: body.handle,
          digest: stageDigest,
          expiresAt: "2026-11-19T00:00:00.000Z",
          rows: [{ sourceRow: 1, studentId: "26-0041", name: "Student One" }],
          newIdentities: 1,
          newMemberships: 1,
          confirmationAllowed: true,
        });
      }
      throw Error(`Unexpected action: ${String(body.action)}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    await act(async () => button(container, "Add student row").click());
    await setInputValue(inputByLabel(rowFieldset(container, 1), "Name"), "Student One");
    await setInputValue(inputByLabel(rowFieldset(container, 1), "Student ID"), "26-0041");
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Reg p.41");
    await setInputValue(inputByLabel(rowFieldset(container, 2), "Name"), "Student Two");
    await setInputValue(inputByLabel(rowFieldset(container, 2), "Student ID"), "26-0042");

    // 1. Initial preview, edit row 1 correction/reason and row 2 exclude/reason, then trigger 409 on Preview roster corrections
    await act(async () => button(container, "Preview roster").click());
    await setInputValue(inputByLabel(rowFieldset(container, 1), "Corrected student ID"), "26-9991");
    await setInputValue(
      inputByLabel(rowFieldset(container, 1), "Reason (for correction or exclusion)"),
      "Corrected ID",
    );
    await act(async () => inputByLabel(rowFieldset(container, 2), "Exclude this row").click());
    await setInputValue(
      inputByLabel(rowFieldset(container, 2), "Reason (for correction or exclusion)"),
      "Not enrolled",
    );

    await act(async () => button(container, "Preview roster corrections").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Roster source or directory changed.",
    );
    expect(maybeButton(container, "Edit source rows")).toBeUndefined();
    expect(inputByLabel(rowFieldset(container, 1), "Name").disabled).toBe(false);
    expect(inputByLabel(container, "Source note (optional)").value).toBe("Reg p.41");

    // Clicking Preview roster right after preview_roster 409 sends resolutions: [] and omits expectedSourceDigest
    await act(async () => button(container, "Preview roster").click());
    expect(previewInputs[2].resolutions).toEqual([]);
    expect(Object.hasOwn(previewInputs[2], "expectedSourceDigest")).toBe(false);
    expect(inputByLabel(rowFieldset(container, 1), "Corrected student ID").value).toBe("");
    expect(
      inputByLabel(rowFieldset(container, 1), "Reason (for correction or exclusion)").value,
    ).toBe("");
    expect(inputByLabel(rowFieldset(container, 2), "Exclude this row").checked).toBe(false);
    expect(
      inputByLabel(rowFieldset(container, 2), "Reason (for correction or exclusion)").value,
    ).toBe("");

    // 2. Now edit resolutions, preview corrections, and trigger 409 on stage_roster
    await setInputValue(inputByLabel(rowFieldset(container, 1), "Corrected student ID"), "26-0041");
    await setInputValue(
      inputByLabel(rowFieldset(container, 1), "Reason (for correction or exclusion)"),
      "Verified again",
    );
    await act(async () => inputByLabel(rowFieldset(container, 2), "Exclude this row").click());
    await setInputValue(
      inputByLabel(rowFieldset(container, 2), "Reason (for correction or exclusion)"),
      "Still not enrolled",
    );
    await act(async () => button(container, "Preview roster corrections").click());
    await act(async () => button(container, "Stage roster for review").click());

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Roster source or directory changed.",
    );
    expect(maybeButton(container, "Stage roster for review")).toBeUndefined();
    expect(JSON.parse(win.sessionStorage.getItem(`fte-roster-setup:${sessionKey}`)!)).toEqual({});

    // Clicking Preview roster right after stage_roster 409 sends resolutions: [] and succeeds cleanly
    await act(async () => button(container, "Preview roster").click());
    expect(previewInputs[4].resolutions).toEqual([]);
    expect(Object.hasOwn(previewInputs[4], "expectedSourceDigest")).toBe(false);
    expect(inputByLabel(rowFieldset(container, 1), "Corrected student ID").value).toBe("");
    expect(inputByLabel(rowFieldset(container, 2), "Exclude this row").checked).toBe(false);
    await act(async () => button(container, "Stage roster for review").click());
    expect(container.textContent).toContain("Status: review");
  });

  it("clears recovery without wedging on stage_roster HTTP 400/409, while locking uncertain=true on HTTP 503", async () => {
    let stageAttempt = 0;

    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: [],
        });
      }
      if (body.action === "preview_roster") {
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "c".repeat(64),
          directoryRevision: "1",
          reviewed: [
            {
              row: 1,
              input: { name: "Student X", studentId: "26-0040" },
              normalizedId: "26-0040",
              status: "new_id_candidate",
              problems: [],
            },
          ],
          excludedRows: [],
          unresolvedCount: 0,
          candidateCount: 1,
        });
      }
      if (body.action === "stage_roster") {
        stageAttempt++;
        if (stageAttempt === 1) {
          return new Response(JSON.stringify({ error: "Validation failed" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (stageAttempt === 2) {
          return new Response(JSON.stringify({ error: "Directory conflict" }), {
            status: 409,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "Database unavailable" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (body.action === "inspect_roster") {
        return payload({
          status: "review",
          handle: body.handle,
          digest: stageDigest,
          rows: [{ sourceRow: 1, studentId: "26-0040", name: "Student X" }],
          confirmationAllowed: true,
        });
      }
      throw Error(`Unexpected action: ${String(body.action)}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);
    const rosterKey = `fte-roster-setup:${sessionKey}`;

    await setInputValue(inputByLabel(container, "Name"), "Student X");
    await setInputValue(inputByLabel(container, "Student ID"), "26-0040");
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Reg p.40");
    await act(async () => button(container, "Preview roster").click());

    // HTTP 400 clears rosterHandle/pending without wedging uncertain=true
    await act(async () => button(container, "Stage roster for review").click());
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({});
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Mutation controls are locked");
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(false);
    expect(maybeButton(container, "Check original roster result")).toBeUndefined();

    // HTTP 409 clears rosterHandle/pending and stale preview without wedging uncertain=true
    await act(async () => button(container, "Stage roster for review").click());
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({});
    expect(container.textContent).not.toContain("Mutation controls are locked");
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(false);
    expect(maybeButton(container, "Check original roster result")).toBeUndefined();
    expect(maybeButton(container, "Stage roster for review")).toBeUndefined();

    // Re-preview after HTTP 409 conflict, then HTTP 503 retains rosterHandle/pending and wedges uncertain=true
    await act(async () => button(container, "Preview roster").click());
    await act(async () => button(container, "Stage roster for review").click());
    const stored503 = JSON.parse(win.sessionStorage.getItem(rosterKey)!);
    expect(stored503.pending).toBe("roster");
    expect(stored503.rosterHandle).toMatch(/^[a-f0-9-]{36}$/);
    expect(container.textContent).toContain("Mutation controls are locked");
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(button(container, "Check original roster result").disabled).toBe(false);

    await act(async () => button(container, "Check original roster result").click());
    expect(container.textContent).toContain("Row 1: Student X · 26-0040");
  });

  it("dismisses unknown/expired handles into dismissedHandles across remount/reload, while keeping pending handles non-dismissible and locked", async () => {
    let mode: "unknown" | "expired-pair" | "pending-pair" = "unknown";
    const inspectedHandles: string[] = [];

    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.action === "bootstrap" || body.action === "reload") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: mode === "unknown" ? [rosterUuid] : [rosterUuid, secondRosterUuid],
        });
      }
      if (body.action === "inspect_roster") {
        const handle = String(body.handle);
        inspectedHandles.push(handle);
        if (mode === "unknown") {
          return payload({ status: "unknown", automaticRetryAllowed: false });
        }
        if (mode === "expired-pair") {
          return payload({ status: "expired", automaticRetryAllowed: false });
        }
        return payload({
          status: "pending",
          handle,
          receipt: { status: "unknown", automaticRetryAllowed: false },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
      }
      throw Error(`Unexpected action: ${String(body.action)}`);
    });

    const rosterKey = `fte-roster-setup:${sessionKey}`;
    const win = await mountInJsdom(send);

    // 1. status === "unknown" -> "Dismiss unrecorded draft"
    const unknownContainer = await renderMounted(createElement(StudentRosterSection), win);
    await act(async () => button(unknownContainer, "Check original roster result").click());
    await act(async () => button(unknownContainer, "Dismiss unrecorded draft").click());
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      dismissedHandles: [rosterUuid],
    });
    expect((unknownContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(
      false,
    );

    // 2. status === "expired" -> advances pendingHandles[0] to pendingHandles[1], persists across remount & reload
    await act(async () => root?.unmount());
    root = undefined;
    win.sessionStorage.clear();
    inspectedHandles.length = 0;
    mode = "expired-pair";

    let expiredContainer = await renderMounted(createElement(StudentRosterSection), win);
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });

    await act(async () => button(expiredContainer, "Check original roster result").click());
    expect(inspectedHandles).toEqual([rosterUuid]);
    await act(async () => button(expiredContainer, "Dismiss expired draft").click());

    // Immediately advances to pendingHandles[1] and records dismissed handle
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
      dismissedHandles: [rosterUuid],
    });
    expect((expiredContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);

    // Remount while bootstrap still returns both handles -> keeps secondRosterUuid active and rosterUuid dismissed
    await act(async () => root?.unmount());
    root = undefined;
    expiredContainer = await renderMounted(createElement(StudentRosterSection), win);
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
      dismissedHandles: [rosterUuid],
    });

    await act(async () => button(expiredContainer, "Check original roster result").click());
    expect(inspectedHandles).toEqual([rosterUuid, secondRosterUuid]);
    await act(async () => button(expiredContainer, "Dismiss expired draft").click());
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      dismissedHandles: [rosterUuid, secondRosterUuid],
    });
    expect((expiredContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(
      false,
    );

    // Reload and remount do not re-adopt dismissed handles
    await act(async () => button(expiredContainer, "Check saved roster").click());
    expect((expiredContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(
      false,
    );
    await act(async () => root?.unmount());
    root = undefined;
    expiredContainer = await renderMounted(createElement(StudentRosterSection), win);
    expect((expiredContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(
      false,
    );
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      dismissedHandles: [rosterUuid, secondRosterUuid],
    });

    // 3. status === "pending" -> non-dismissible lock; Check saved roster & remount never admit a second import
    await act(async () => root?.unmount());
    root = undefined;
    win.sessionStorage.clear();
    inspectedHandles.length = 0;
    mode = "pending-pair";

    let pendingContainer = await renderMounted(createElement(StudentRosterSection), win);
    await act(async () => button(pendingContainer, "Check original roster result").click());
    expect(inspectedHandles).toEqual([rosterUuid]);
    expect(maybeButton(pendingContainer, "Clear unconfirmed handle")).toBeUndefined();
    expect(
      [...pendingContainer.querySelectorAll("label")].some((el) =>
        el.textContent?.includes("confirm clearing this unconfirmed handle"),
      ),
    ).toBe(false);
    expect(
      pendingContainer.querySelector('section[aria-label="Roster confirmation"]')?.textContent,
    ).toContain(
      "Still waiting on the server. Click Check original roster result before trying again.",
    );
    expect((pendingContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(button(pendingContainer, "Preview roster").disabled).toBe(true);
    expect(maybeButton(pendingContainer, "Stage roster for review")).toBeUndefined();
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });

    // Check saved roster keeps the pending handle locked and retains storage
    await act(async () => button(pendingContainer, "Check saved roster").click());
    expect((pendingContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(maybeButton(pendingContainer, "Clear unconfirmed handle")).toBeUndefined();
    expect(maybeButton(pendingContainer, "Stage roster for review")).toBeUndefined();
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });

    // Remounting keeps the same handle locked without advancing or admitting a second import
    await act(async () => root?.unmount());
    root = undefined;
    pendingContainer = await renderMounted(createElement(StudentRosterSection), win);
    expect((pendingContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(maybeButton(pendingContainer, "Clear unconfirmed handle")).toBeUndefined();
    expect(maybeButton(pendingContainer, "Stage roster for review")).toBeUndefined();
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });
  });

  it("handles confirm_roster timeout -> inspect_roster applied -> automatic reload, Start another import, Check saved roster, and storage unavailability fail-closed", async () => {
    let settleLateConfirm!: () => void;
    let confirmCalls = 0;
    let reloadCount = 0;
    let stagedHandle = "";

    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const action = String(body.action);
      if (action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 4, identities: [], memberships: [] },
          pendingHandles: [],
        });
      }
      if (action === "preview_roster") {
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "c".repeat(64),
          directoryRevision: "4",
          reviewed: [
            {
              row: 1,
              input: { name: "Timed Out Confirm", studentId: "26-0030" },
              normalizedId: "26-0030",
              status: "new_id_candidate",
              problems: [],
            },
          ],
          excludedRows: [],
          unresolvedCount: 0,
          candidateCount: 1,
        });
      }
      if (action === "stage_roster") {
        stagedHandle = String(body.handle);
        return payload({
          status: "review",
          handle: stagedHandle,
          digest: stageDigest,
          expiresAt: "2026-11-19T00:00:00.000Z",
          rows: [{ sourceRow: 1, studentId: "26-0030", name: "Timed Out Confirm" }],
          newIdentities: 1,
          newMemberships: 1,
          confirmationAllowed: true,
        });
      }
      if (action === "confirm_roster") {
        confirmCalls++;
        return new Promise<Response>((resolve) => {
          settleLateConfirm = () =>
            resolve(
              payload({
                status: "applied",
                handle: stagedHandle,
              }),
            );
        });
      }
      if (action === "inspect_roster") {
        return payload({
          status: "applied",
          handle: stagedHandle,
          receipt: {
            status: "applied",
            requestId: "00000000-0000-4000-8000-000000000091",
            planId: "00000000-0000-4000-8000-000000000092",
            digest: stageDigest,
            revision: 5,
            insertedIdentities: 1,
            insertedMemberships: 1,
            historicalReceipt: true,
          },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
      }
      if (action === "reload") {
        reloadCount++;
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster:
            reloadCount === 1
              ? {
                  revision: 5,
                  identities: [{ studentId: "26-0030", name: "Timed Out Confirm" }],
                  memberships: [{ termId: "term", studentId: "26-0030" }],
                }
              : {
                  revision: 6,
                  identities: [
                    { studentId: "26-0030", name: "Timed Out Confirm" },
                    { studentId: "26-0031", name: "Reloaded Student" },
                  ],
                  memberships: [
                    { termId: "term", studentId: "26-0030" },
                    { termId: "term", studentId: "26-0031" },
                  ],
                },
          pendingHandles: [],
        });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    await setInputValue(inputByLabel(container, "Name"), "Timed Out Confirm");
    await setInputValue(inputByLabel(container, "Student ID"), "26-0030");
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Reg p.30");
    await act(async () => button(container, "Preview roster").click());
    await act(async () => button(container, "Stage roster for review").click());
    await act(async () =>
      inputByLabel(
        container,
        "I reviewed the student list and confirm importing these rows",
      ).click(),
    );

    vi.useFakeTimers();
    await act(async () => button(container, "Confirm roster import").click());
    await act(async () => vi.advanceTimersByTime(15_001));

    const rosterKey = `fte-roster-setup:${sessionKey}`;
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: stagedHandle,
      pending: "roster",
    });
    expect(button(container, "Confirm roster import").disabled).toBe(true);
    expect(button(container, "Check original roster result").disabled).toBe(false);

    await act(async () => button(container, "Check original roster result").click());
    expect(reloadCount).toBe(1);
    expect(container.textContent).toContain("Roster import applied");
    expect(container.textContent).toContain("Roster revision: 5");
    expect(container.textContent).toContain("26-0030 · Timed Out Confirm");
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({});

    await act(async () => settleLateConfirm());
    expect(confirmCalls).toBe(1);

    vi.useRealTimers();

    // Start another import resets applied receipt and form state
    await act(async () => button(container, "Start another import").click());
    expect(container.textContent).not.toContain("Roster import applied");
    expect(inputByLabel(container, "Name").value).toBe("");
    expect(maybeButton(container, "Edit source rows")).toBeUndefined();

    // Check saved roster manually triggers reload
    await act(async () => button(container, "Check saved roster").click());
    expect(reloadCount).toBe(2);
    expect(container.textContent).toContain("Roster revision: 6");
    expect(container.textContent).toContain("26-0031 · Reloaded Student");

    // Storage unavailability at bootstrap fails closed
    await act(async () => root?.unmount());
    root = undefined;
    vi.stubGlobal("sessionStorage", {
      getItem: () => null,
      setItem: () => {
        throw Error("quota");
      },
      removeItem: () => {},
    });
    const failedStorageContainer = await renderMounted(createElement(StudentRosterSection), win);
    expect(failedStorageContainer.querySelector('[role="alert"]')?.textContent).toContain(
      "Browser storage is unavailable",
    );
    expect((failedStorageContainer.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(
      true,
    );
    expect(button(failedStorageContainer, "Preview roster").disabled).toBe(true);
  });

  it("disables Approve checklist in ClearanceOperatorSetup when verifiedStudentCount is 0, displays cross-page fte-roster-setup notice, and preserves legacy rosterHandle across configuration save and initialization recovery", async () => {
    const manualDraft = {
      templateId: "template",
      termId: "term",
      revision: 1,
      term: "Synthetic term",
      applicableGroups: ["All verified students imported for this term"],
      requirements: [
        {
          id: "req-1",
          label: "Manual clearance",
          kind: "manual" as const,
          sourceId: "paper",
          manualVerification: true,
          verificationGuidance: "Check signed slip",
        },
      ],
      signoffRoles: ["president"],
    };
    const envelope = projectConfigurationEnvelope(manualDraft);

    let verifiedCount = 0;
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const action = String(body.action);
      if (action === "bootstrap" || action === "reload") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          rosterSummary: { revision: verifiedCount, verifiedStudentCount: verifiedCount },
          sourceCatalog: { payments: [], attendance: [] },
          configuration: {
            versions: [
              {
                revision: 1,
                digest: "b".repeat(64),
                actor: "primary:00000000-0000-4000-8000-000000000071",
                draft: envelope,
              },
            ],
            approvals: [],
            active: verifiedCount === 0 ? null : { revision: 1, digest: "b".repeat(64) },
            audit: [],
          },
        });
      }
      if (action === "stage_configuration") {
        return payload({
          revision: 2,
          digest: "e".repeat(64),
          actor: "primary:00000000-0000-4000-8000-000000000071",
          draft: envelope,
        });
      }
      if (action === "plan_initialization") {
        return payload({
          termId: "term",
          templateId: "template",
          generation: 1,
          revision: 1,
          digest: "b".repeat(64),
          rosterRevision: 1,
          studentIds: ["26-0001"],
          template: envelope.template,
        });
      }
      if (action === "initialize") {
        return new Promise<Response>(() => {});
      }
      if (action === "recover_initialization") {
        return payload({ status: "committed" });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    win.sessionStorage.setItem(
      `fte-roster-setup:${sessionKey}`,
      JSON.stringify({ rosterHandle: rosterUuid, pending: "roster" }),
    );
    const zeroContainer = await renderMounted(createElement(ClearanceOperatorSetup), win);

    expect(zeroContainer.querySelector("h1")).toBeNull();
    expect(zeroContainer.querySelector("h2")?.textContent).toBe(
      "Set up clearance for Synthetic term",
    );
    expect(zeroContainer.textContent).toContain("0 verified students are on the roster.");
    expect(zeroContainer.textContent).toContain(
      "A student roster import from an earlier session is still waiting.",
    );
    expect(zeroContainer.querySelector('a[href="/admin/settings/roster"]')).not.toBeNull();
    expect(button(zeroContainer, "Approve checklist").disabled).toBe(true);
    const approveCheckbox = inputByLabel(
      zeroContainer,
      "I checked this exact checklist and the student roster",
    );
    if (!approveCheckbox.disabled) {
      await act(async () => approveCheckbox.click());
    }
    expect(button(zeroContainer, "Approve checklist").disabled).toBe(true);

    // Remount with legacy rosterHandle in fte-clearance-setup and verifiedStudentCount = 1
    await act(async () => root?.unmount());
    root = undefined;
    win.sessionStorage.clear();
    verifiedCount = 1;
    const clearanceKey = `fte-clearance-setup:${sessionKey}`;
    win.sessionStorage.setItem(
      clearanceKey,
      JSON.stringify({ rosterHandle: rosterUuid, pending: "roster" }),
    );

    const activeContainer = await renderMounted(createElement(ClearanceOperatorSetup), win);
    expect(activeContainer.textContent).toContain("1 verified student is on the roster.");
    expect(activeContainer.textContent).toContain(
      "A student roster import from an earlier session is still waiting.",
    );
    await act(async () =>
      inputByLabel(
        activeContainer,
        "I checked this exact checklist and the student roster",
      ).click(),
    );
    expect(button(activeContainer, "Approve checklist").disabled).toBe(false);

    await act(async () => button(activeContainer, "Save reviewed draft").click());
    const storedAfterStage = JSON.parse(win.sessionStorage.getItem(clearanceKey)!);
    expect(storedAfterStage.rosterHandle).toBe(rosterUuid);

    await act(async () => button(activeContainer, "Preview students").click());
    await act(async () =>
      inputByLabel(
        activeContainer,
        "I checked these students and want to create their clearance records",
      ).click(),
    );

    vi.useFakeTimers();
    await act(async () => button(activeContainer, "Create clearance records").click());
    await act(async () => vi.advanceTimersByTime(15_001));

    const storedDuringTimeout = JSON.parse(win.sessionStorage.getItem(clearanceKey)!);
    expect(storedDuringTimeout.rosterHandle).toBe(rosterUuid);
    expect(storedDuringTimeout.pending).toBe("initialization");
    expect(storedDuringTimeout.initId).toMatch(/^[a-f0-9-]{36}$/);

    await act(async () => button(activeContainer, "Check if the last create finished").click());
    const storedAfterRecover = JSON.parse(win.sessionStorage.getItem(clearanceKey)!);
    expect(storedAfterRecover.rosterHandle).toBe(rosterUuid);
    expect(storedAfterRecover.initId).toBeUndefined();
    expect(storedAfterRecover.pending).toBeUndefined();
  });

  it("keeps delayed stage_roster (503) non-dismissible across remount and Check saved roster until server resolves to expired", async () => {
    let stageCalls = 0;
    let serverHandle = "";
    let serverStatus: "pending" | "expired" = "pending";

    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const action = String(body.action);
      if (action === "bootstrap" || action === "reload") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: serverHandle ? [serverHandle] : [],
        });
      }
      if (action === "preview_roster") {
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "c".repeat(64),
          directoryRevision: "1",
          reviewed: [
            {
              row: 1,
              input: { name: "Delayed Stage Student", studentId: "26-0071" },
              normalizedId: "26-0071",
              status: "new_id_candidate",
              problems: [],
            },
          ],
          excludedRows: [],
          unresolvedCount: 0,
          candidateCount: 1,
        });
      }
      if (action === "stage_roster") {
        stageCalls++;
        serverHandle = String(body.handle);
        serverStatus = "pending";
        return new Response(JSON.stringify({ error: "Service unavailable" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (action === "inspect_roster") {
        expect(body.handle).toBe(serverHandle);
        if (serverStatus === "pending") {
          return payload({
            status: "pending",
            handle: serverHandle,
            receipt: { status: "unknown", automaticRetryAllowed: false },
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          });
        }
        return payload({ status: "expired", automaticRetryAllowed: false });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    const rosterKey = `fte-roster-setup:${sessionKey}`;
    let container = await renderMounted(createElement(StudentRosterSection), win);

    await setInputValue(inputByLabel(container, "Name"), "Delayed Stage Student");
    await setInputValue(inputByLabel(container, "Student ID"), "26-0071");
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Reg p.71");
    await act(async () => button(container, "Preview roster").click());
    await act(async () => button(container, "Stage roster for review").click());

    expect(stageCalls).toBe(1);
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: serverHandle,
      pending: "roster",
    });

    // Remount while server still reports pending
    await act(async () => root?.unmount());
    root = undefined;
    container = await renderMounted(createElement(StudentRosterSection), win);

    await act(async () => button(container, "Check original roster result").click());
    expect(maybeButton(container, "Clear unconfirmed handle")).toBeUndefined();
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(maybeButton(container, "Stage roster for review")).toBeUndefined();

    await act(async () => button(container, "Check saved roster").click());
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(stageCalls).toBe(1);

    // Server resolves handle to expired -> dismissal becomes possible
    serverStatus = "expired";
    await act(async () => button(container, "Check original roster result").click());
    await act(async () => button(container, "Dismiss expired draft").click());
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(false);
    expect(stageCalls).toBe(1);
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      dismissedHandles: [serverHandle],
    });
  });

  it("keeps delayed confirm_roster (timeout + remount) non-dismissible while pending until server resolves to applied", async () => {
    let stageCalls = 0;
    let confirmCalls = 0;
    let serverHandle = "";
    let serverStatus: "review" | "pending" | "applied" = "review";
    let settleConfirm!: () => void;

    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const action = String(body.action);
      if (action === "bootstrap" || action === "reload") {
        const applied = serverStatus === "applied";
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: applied
            ? {
                revision: 2,
                identities: [{ studentId: "26-0072", name: "Delayed Confirm Student" }],
                memberships: [{ termId: "term", studentId: "26-0072" }],
              }
            : { revision: 1, identities: [], memberships: [] },
          pendingHandles: serverHandle && !applied ? [serverHandle] : [],
        });
      }
      if (action === "preview_roster") {
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "c".repeat(64),
          directoryRevision: "1",
          reviewed: [
            {
              row: 1,
              input: { name: "Delayed Confirm Student", studentId: "26-0072" },
              normalizedId: "26-0072",
              status: "new_id_candidate",
              problems: [],
            },
          ],
          excludedRows: [],
          unresolvedCount: 0,
          candidateCount: 1,
        });
      }
      if (action === "stage_roster") {
        stageCalls++;
        serverHandle = String(body.handle);
        return payload({
          status: "review",
          handle: serverHandle,
          digest: stageDigest,
          expiresAt: "2026-11-19T00:00:00.000Z",
          rows: [{ sourceRow: 1, studentId: "26-0072", name: "Delayed Confirm Student" }],
          newIdentities: 1,
          newMemberships: 1,
          confirmationAllowed: true,
        });
      }
      if (action === "confirm_roster") {
        confirmCalls++;
        serverStatus = "pending";
        return new Promise<Response>((resolve) => {
          settleConfirm = () =>
            resolve(
              payload({
                status: "applied",
                handle: serverHandle,
              }),
            );
        });
      }
      if (action === "inspect_roster") {
        expect(body.handle).toBe(serverHandle);
        if (serverStatus === "pending") {
          return payload({
            status: "pending",
            handle: serverHandle,
            receipt: { status: "unknown", automaticRetryAllowed: false },
            automaticRetryAllowed: false,
            confirmationAllowed: false,
          });
        }
        return payload({
          status: "applied",
          handle: serverHandle,
          receipt: {
            status: "applied",
            requestId: "00000000-0000-4000-8000-000000000072",
            planId: "00000000-0000-4000-8000-000000000073",
            digest: stageDigest,
            revision: 2,
            insertedIdentities: 1,
            insertedMemberships: 1,
            historicalReceipt: true,
          },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    const rosterKey = `fte-roster-setup:${sessionKey}`;
    let container = await renderMounted(createElement(StudentRosterSection), win);

    await setInputValue(inputByLabel(container, "Name"), "Delayed Confirm Student");
    await setInputValue(inputByLabel(container, "Student ID"), "26-0072");
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Reg p.72");
    await act(async () => button(container, "Preview roster").click());
    await act(async () => button(container, "Stage roster for review").click());
    await act(async () =>
      inputByLabel(
        container,
        "I reviewed the student list and confirm importing these rows",
      ).click(),
    );

    vi.useFakeTimers();
    await act(async () => button(container, "Confirm roster import").click());
    await act(async () => vi.advanceTimersByTime(15_001));
    vi.useRealTimers();

    expect(stageCalls).toBe(1);
    expect(confirmCalls).toBe(1);
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);

    // Remount while confirm_roster remains pending on the server
    await act(async () => root?.unmount());
    root = undefined;
    container = await renderMounted(createElement(StudentRosterSection), win);

    await act(async () => button(container, "Check original roster result").click());
    expect(maybeButton(container, "Clear unconfirmed handle")).toBeUndefined();
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(maybeButton(container, "Confirm roster import")).toBeUndefined();

    await act(async () => button(container, "Check saved roster").click());
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(stageCalls).toBe(1);
    expect(confirmCalls).toBe(1);

    // Server resolves confirm to applied
    serverStatus = "applied";
    await act(async () => button(container, "Check original roster result").click());
    await act(async () => settleConfirm());
    expect(container.textContent).toContain("Roster import applied");
    expect(container.textContent).toContain("26-0072 · Delayed Confirm Student");
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(false);
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({});
    expect(stageCalls).toBe(1);
    expect(confirmCalls).toBe(1);
  });

  it("mounted StudentRosterSection fails closed on malformed legacy fte-clearance-setup:* storage while allowing valid non-roster legacy records", async () => {
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.action === "bootstrap") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision: 1, identities: [], memberships: [] },
          pendingHandles: [],
        });
      }
      throw Error(`Unexpected action: ${String(body.action)}`);
    });

    const win = await mountInJsdom(send);
    const legacyKey = `fte-clearance-setup:${sessionKey}`;

    const malformedCases = [
      '{"rosterHandle":"1111',
      "[]",
      '"string"',
      JSON.stringify({ rosterHandle: "bad-id" }),
      JSON.stringify({ pending: "roster" }),
      JSON.stringify({ extra: true }),
    ];

    for (const rawBytes of malformedCases) {
      win.sessionStorage.clear();
      win.sessionStorage.setItem(legacyKey, rawBytes);
      const container = await renderMounted(createElement(StudentRosterSection), win);
      expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled, rawBytes).toBe(
        true,
      );
      expect(button(container, "Preview roster").disabled, rawBytes).toBe(true);
      expect(container.querySelector('[role="alert"]')?.textContent, rawBytes).toContain(
        "Browser storage is unavailable. Reload or use a standard browser window to import.",
      );
      expect(win.sessionStorage.getItem(legacyKey), rawBytes).toBe(rawBytes);
      await act(async () => root?.unmount());
      root = undefined;
    }

    const validNonRosterCases = [
      "{}",
      JSON.stringify({ pending: "configuration" }),
      JSON.stringify({ initId: rosterUuid, pending: "initialization" }),
    ];

    for (const rawBytes of validNonRosterCases) {
      win.sessionStorage.clear();
      win.sessionStorage.setItem(legacyKey, rawBytes);
      const container = await renderMounted(createElement(StudentRosterSection), win);
      expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled, rawBytes).toBe(
        false,
      );
      expect(button(container, "Preview roster").disabled, rawBytes).toBe(false);
      expect(container.querySelector('[role="alert"]'), rawBytes).toBeNull();
      expect(win.sessionStorage.getItem(legacyKey), rawBytes).toBe(rawBytes);
      await act(async () => root?.unmount());
      root = undefined;
    }
  });

  it("preserves focus on Name when typing clears appliedReceipt, moves focus to Verify and import students on Start another import, and reports non-mutation 503 errors cleanly", async () => {
    let failNextPreview = false;
    let revision = 1;

    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const action = String(body.action);
      if (action === "bootstrap" || action === "reload") {
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Synthetic term",
          roster: { revision, identities: [], memberships: [] },
          pendingHandles: [],
        });
      }
      if (action === "preview_roster") {
        if (failNextPreview) {
          failNextPreview = false;
          return new Response(JSON.stringify({ error: "Unavailable" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
        return payload({
          mode: "preview_only",
          termId: "term",
          sourceDigest: "c".repeat(64),
          directoryRevision: String(revision),
          reviewed: [
            {
              row: 1,
              input: (body.input as { rows: Array<{ name?: string; studentId?: string }> }).rows[0],
              normalizedId: "26-0091",
              status: "new_id_candidate",
              problems: [],
            },
          ],
          excludedRows: [],
          unresolvedCount: 0,
          candidateCount: 1,
        });
      }
      if (action === "stage_roster") {
        return payload({
          status: "review",
          handle: body.handle,
          digest: stageDigest,
          expiresAt: "2026-11-19T00:00:00.000Z",
          rows: [{ sourceRow: 1, studentId: "26-0091", name: "Receipt Focus Student" }],
          newIdentities: 1,
          newMemberships: 1,
          confirmationAllowed: true,
        });
      }
      if (action === "confirm_roster") {
        revision += 1;
        return payload({
          status: "applied",
          handle: body.handle,
          receipt: {
            status: "applied",
            requestId: "00000000-0000-4000-8000-000000000081",
            planId: "00000000-0000-4000-8000-000000000082",
            digest: stageDigest,
            revision,
            insertedIdentities: 1,
            insertedMemberships: 1,
            historicalReceipt: true,
          },
          automaticRetryAllowed: false,
          confirmationAllowed: false,
        });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    const completeImport = async (studentId: string) => {
      await setInputValue(inputByLabel(container, "Name"), "Receipt Focus Student");
      await setInputValue(inputByLabel(container, "Student ID"), studentId);
      await setInputValue(inputByLabel(container, "Source note (optional)"), "Reg p.91");
      await act(async () => button(container, "Preview roster").click());
      await act(async () => button(container, "Stage roster for review").click());
      await act(async () =>
        inputByLabel(
          container,
          "I reviewed the student list and confirm importing these rows",
        ).click(),
      );
      await act(async () => button(container, "Confirm roster import").click());
      expect(container.textContent).toContain("Roster import applied");
    };

    // 1. Typing into Name clears appliedReceipt without yanking focus away from Name
    await completeImport("26-0091");
    const nameInput = inputByLabel(container, "Name");
    await act(async () => {
      nameInput.focus();
    });
    expect(win.document.activeElement).toBe(nameInput);
    await setInputValue(nameInput, "Next Student");
    expect(container.textContent).not.toContain("Roster import applied");
    expect(win.document.activeElement).toBe(nameInput);

    // 2. Non-mutation 503 while roster === null surfaces connection guidance without locking fieldset
    failNextPreview = true;
    await setInputValue(inputByLabel(container, "Student ID"), "26-0092");
    await setInputValue(inputByLabel(container, "Source note (optional)"), "Reg p.92");
    await act(async () => button(container, "Preview roster").click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Request could not be completed. Check your connection and try again.",
    );
    expect((container.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(false);

    // 3. Start another import focuses <h2 tabindex="-1">Verify and import students</h2>
    await completeImport("26-0092");
    await act(async () => button(container, "Start another import").click());
    expect(container.textContent).not.toContain("Roster import applied");
    const verifyHeading = [...container.querySelectorAll("h2")].find(
      (h) => h.textContent?.trim() === "Verify and import students",
    );
    expect(verifyHeading?.getAttribute("tabindex")).toBe("-1");
    expect(win.document.activeElement).toBe(verifyHeading);
  });
});
