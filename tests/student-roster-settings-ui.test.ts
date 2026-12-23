import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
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
  usePathname: () => "/admin/roster",
  useRouter: () => ({ prefetch() {}, push() {}, replace() {} }),
  useSearchParams: () => new URLSearchParams(),
}));

import RosterPage from "../app/(admin)/admin/roster/page";
import LegacyRosterPage from "../app/(admin)/admin/settings/roster/page";
import AdminSettingsPage from "../app/(admin)/admin/settings/page";
import { AdminIdentityProvider } from "@/components/admin/ui/admin-identity";
import { ClearanceOperatorSetup } from "@/components/admin/clearance/operator-setup";
import {
  StudentRosterSection,
  migrateLegacyClearanceRosterRecovery,
  readRosterSetupRecovery,
  writeRosterSetupRecovery,
  type RosterSetupRecovery,
} from "@/components/admin/settings/student-roster-section";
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
  const window = instance.window as Window & typeof globalThis;
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  vi.stubGlobal("HTMLDialogElement", window.HTMLDialogElement);
  vi.stubGlobal("Node", window.Node);
  vi.stubGlobal("Element", window.Element);
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    configurable: true,
  });
  vi.stubGlobal("window", instance.window);
  vi.stubGlobal("self", instance.window);
  vi.stubGlobal("document", instance.window.document);
  vi.stubGlobal("navigator", instance.window.navigator);
  vi.stubGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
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

function cell(container: HTMLElement, index: number, field: string) {
  const row = container.querySelectorAll("[data-row]")[index];
  return row.querySelector<HTMLElement>('[data-column="' + field + '"]')!;
}
function locked(container: HTMLElement) {
  return (
    !container.querySelector('[data-row="insertion"]') &&
    !container.textContent?.includes("Review and save (")
  );
}
async function paste(container: HTMLElement, text: string) {
  const event = new dom!.window.Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
  await act(async () => {
    container.querySelector('[role="grid"]')!.dispatchEvent(event);
  });
}
async function key(container: HTMLElement, key: string, options: KeyboardEventInit = {}) {
  const target =
    container.querySelector('[role="grid"] input') ?? container.querySelector('[role="grid"]')!;
  await act(async () => {
    target.dispatchEvent(
      new dom!.window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key,
        ...options,
      }),
    );
  });
}
async function refresh(container: HTMLElement) {
  await act(async () =>
    container.querySelector<HTMLElement>('[aria-label="More actions"]')!.click(),
  );
  await act(async () => button(container, "Refresh list").click());
}
async function openImport(container: HTMLElement) {
  await act(async () => button(container, "Import list").click());
}
function selectByLabel(container: HTMLElement, labelText: string) {
  const label = [...container.querySelectorAll("label")].find((el) => el.textContent === labelText);
  expect(label, `Expected select "${labelText}"`).toBeDefined();
  return label!.control as HTMLSelectElement;
}
async function choose(container: HTMLElement, labelText: string, value: string) {
  const select = selectByLabel(container, labelText);
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new dom!.window.Event("change", { bubbles: true }));
  });
}
async function approve(container: HTMLElement, count = 1) {
  await act(async () =>
    button(container, "Review and save (" + count.toLocaleString() + ")").click(),
  );
  await setInputValue(inputByLabel(container, "Source note"), "Registrar list");
  await act(async () => inputByLabel(container, "I checked the exact student IDs").click());
  expect(button(container, "Save").disabled).toBe(false);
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
  const input = (label!.control ?? label!.querySelector("input")) as HTMLInputElement;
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
  await openImport(container);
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
  it("titles the roster and clearance setup pages without a parent", () => {
    const rosterExpected = {
      title: "Student roster",
      parent: null,
    };
    expect(fallbackPageTitle("/admin/roster")).toEqual(rosterExpected);
    expect(fallbackPageTitle("/admin/roster/")).toEqual(rosterExpected);

    const setupExpected = {
      title: "Clearance setup",
      parent: null,
    };
    expect(fallbackPageTitle("/admin/clearance/setup")).toEqual(setupExpected);
    expect(fallbackPageTitle("/admin/clearance/setup/")).toEqual(setupExpected);
  });

  it("opens the page for council admins and Clearance officers, and shows students only to operators", async () => {
    const officerSession = {
      subject: "officer:00000000-0000-4000-8000-000000000072",
      officerEpoch: 2,
    };
    const open = async (isSuperAdmin: boolean, sections: string[]) => {
      mocks.getAdminAccess.mockResolvedValueOnce({ isSuperAdmin, sections });
      return renderToStaticMarkup(await RosterPage());
    };

    mocks.clearanceSetupAvailable.mockReturnValue(false);
    const disconnected = await open(true, ["settings"]);
    expect(disconnected).toMatch(/not connected/i);
    expect(disconnected).toContain('href="/admin/settings?tab=accounts"');
    expect(disconnected).not.toMatch(/loading roster/i);
    expect(disconnected).not.toContain('href="/admin/clearance/setup"');
    const officerDisconnected = await open(false, ["dashboard", "clearance"]);
    expect(officerDisconnected).toMatch(/not connected/i);
    expect(officerDisconnected).not.toContain('href="/admin/settings?tab=accounts"');
    expect(mocks.hasRosterOperatorAccess).not.toHaveBeenCalled();

    mocks.clearanceSetupAvailable.mockReturnValue(true);
    for (const isSuperAdmin of [true, false]) {
      mocks.readClearanceOperatorSession.mockResolvedValueOnce(officerSession);
      const connected = await open(isSuperAdmin, ["dashboard", "clearance"]);
      expect(connected).toMatch(/loading roster/i);
      expect(connected).toContain("Open clearance setup");
      expect(connected).not.toContain("<h1");
      expect(mocks.hasRosterOperatorAccess).toHaveBeenLastCalledWith(officerSession);
    }

    const denied = "This account does not have access to manage the student roster for this term";
    mocks.hasRosterOperatorAccess.mockResolvedValueOnce(false);
    expect(await open(false, ["dashboard", "clearance"])).toContain(denied);
    mocks.readClearanceOperatorSession.mockResolvedValueOnce(null);
    expect(await open(false, ["dashboard", "clearance"])).toContain(denied);
    mocks.readClearanceOperatorSession.mockRejectedValueOnce(new ClearanceAccessError(503));
    const unauthorized = await open(true, ["settings"]);
    expect(unauthorized).toContain(denied);
    expect(unauthorized).not.toMatch(/loading roster/i);
  });

  it("hides the page from officers without Clearance, including Settings editors", async () => {
    for (const sections of [["dashboard"], ["dashboard", "settings", "officers"]]) {
      mocks.getAdminAccess.mockResolvedValueOnce({ isSuperAdmin: false, sections });
      mocks.hasRosterOperatorAccess.mockResolvedValueOnce(false);
      await expect(RosterPage()).rejects.toThrow("not-found");
    }
    mocks.getAdminAccess.mockRejectedValueOnce(Error("redirect:/access"));
    mocks.readClearanceOperatorSession.mockClear();
    await expect(RosterPage()).rejects.toThrow("redirect:/access");
    expect(mocks.readClearanceOperatorSession).not.toHaveBeenCalled();
  });

  it("redirects both old roster addresses", async () => {
    expect(() => LegacyRosterPage()).toThrow("redirect:/admin/roster");
    await expect(
      AdminSettingsPage({ searchParams: Promise.resolve({ tab: "roster" }) }),
    ).rejects.toThrow("redirect:/admin/roster");
  });

  it("renders ClearanceOperatorSetup SSR with h2 Set up clearance and a roster link without inline roster import controls", () => {
    const html = renderToStaticMarkup(createElement(ClearanceOperatorSetup));
    expect(html).toContain('<h2 tabindex="-1">Set up clearance</h2>');
    expect(html).not.toContain("<h1");
    expect(html).toContain('href="/admin/roster"');
    expect(html).not.toContain("2. Verify the roster");
    expect(html).not.toContain("Add student row");
    expect(html).not.toContain("Stage roster for review");
  });
});

describe.skipIf(!jsdomModule)("mounted student roster settings UI", () => {
  it("keeps edited rows unique, cancels with Escape, pastes by header and saves only the reviewed changes", async () => {
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      if (request.action === "preview_roster")
        return payload({ sourceDigest: stageDigest, unresolvedCount: 0, candidateCount: 2 });
      if (request.action === "stage_roster")
        return payload({
          status: "review",
          handle: request.handle,
          digest: stageDigest,
          confirmationAllowed: true,
          rows: request.input.rows.map((row: object, index: number) => ({
            ...row,
            sourceRow: index + 1,
            profile: request.input.details.profiles[index],
          })),
        });
      if (request.action === "confirm_roster")
        return payload({ status: "applied", receipt: { revision: 2, insertedMemberships: 1 } });
      return payload({
        termId: "term",
        templateId: "template",
        termLabel: "Synthetic term",
        roster: {
          revision: 1,
          profiles: {},
          identities: [{ studentId: "0007", name: "Sample Name" }],
          memberships: [{ studentId: "0007", termId: "term" }],
        },
      });
    });
    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);
    await key(container, "ArrowDown");
    await key(container, "ArrowRight");
    await key(container, "F2");
    await setInputValue(container.querySelector("[role=grid] input")!, "Wrong");
    await key(container, "Escape");
    expect(cell(container, 1, "name").textContent).toBe("Sample Name");
    await key(container, "Dead");
    expect(win.document.activeElement).toBe(container.querySelector("[role=grid] input"));
    await setInputValue(container.querySelector("[role=grid] input")!, "Ñ");
    await key(container, "Enter");
    expect(cell(container, 1, "name").textContent).toBe("Ñ");
    expect(container.querySelectorAll('[data-row="saved-0007"]')).toHaveLength(1);
    await key(container, "Home", { ctrlKey: true });
    await paste(container, "Year\tStudent ID\tName\tProgram\n3\t23190010\tPeña\tBEEd");
    expect(cell(container, 1, "studentId").textContent).toContain("23-1-90010");
    await key(container, "z", { ctrlKey: true });
    expect(container.querySelectorAll("[data-row]")).toHaveLength(2);
    await key(container, "z", { ctrlKey: true, shiftKey: true });
    expect(send).toHaveBeenCalledTimes(1);
    await approve(container, 2);
    expect(send).toHaveBeenCalledTimes(2);
    await act(async () => button(container, "Save").click());
    const requests = send.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(requests.map((request) => request.action)).toEqual([
      "bootstrap",
      "preview_roster",
      "stage_roster",
      "confirm_roster",
      "reload",
    ]);
    expect(requests[2].attestations).toEqual([
      { row: 1, studentId: "23-1-90010", evidenceReference: "Registrar list" },
      { row: 2, studentId: "0007", evidenceReference: "Registrar list" },
    ]);
    expect(new Headers(send.mock.calls[0][1]?.headers).get("x-roster-profiles")).toBe("1");
    expect(requests[2].input.rows[1].name).toBe("Sample Name");
    expect(requests[2].input.details.profiles[1].name).toBe("Ñ");
    expect(container.textContent).toContain("Changes saved");
  });

  it("compares registrar rows before loading and skips unavailable edits on an add-only installation", async () => {
    const win = await mountInJsdom(
      vi.fn(async () =>
        payload({
          termId: "term",
          templateId: "template",
          termLabel: "Sample",
          roster: {
            revision: 1,
            identities: [
              { studentId: "001", name: "Original" },
              { studentId: "002", name: "Unchanged" },
              { studentId: "003", name: "Missing" },
            ],
            memberships: [],
          },
        }),
      ),
    );
    const container = await renderMounted(createElement(StudentRosterSection), win);
    await uploadRoster(
      container,
      "synthetic.csv",
      Buffer.from("Student ID,Name\n002,Unchanged\n001,Edited\n23-1-90004,New"),
    );
    expect(container.textContent).toContain(
      "1 added, 1 unchanged, 1 cannot be changed yet. 1 saved student not in this list stays unchanged.",
    );
    expect(container.querySelector("[role=grid] [data-state=Added]")).toBeNull();
    await act(async () => button(container, "Load 1 change").click());
    expect(container.querySelector("[data-state=Added]")?.textContent).toContain("23-1-90004");
    expect(container.querySelector('[data-row="saved-001"]')?.textContent).toContain("Original");
    expect(button(container, "Review and save (1)")).toBeDefined();
  });
  describe("Import list with student details", () => {
    const anaProfile = { name: "Ana Go", program: "BSEd", year: "1", archived: false };
    async function openRoster(details = true) {
      const win = await mountInJsdom(
        vi.fn(async () =>
          payload({
            termId: "term",
            templateId: "template",
            termLabel: "Sample",
            roster: {
              revision: 1,
              identities: [
                { studentId: "22-1-90001", name: "Ana Go" },
                { studentId: "19-00412", name: "Older Style" },
              ],
              ...(details ? { profiles: { "22-1-90001": anaProfile } } : {}),
              memberships: [],
            },
          }),
        ),
      );
      return renderMounted(createElement(StudentRosterSection), win);
    }
    const status = (container: HTMLElement) =>
      container.querySelector(".rg-import .rg-result")!.textContent;
    const alertText = (container: HTMLElement) =>
      container.querySelector(".rg-import [role=alert]")?.textContent;
    const preview = (container: HTMLElement) =>
      [...container.querySelectorAll(".rg-preview tbody tr")].map((row) =>
        [...row.querySelectorAll("td")].map((item) => item.textContent!.trim()),
      );
    const closeDialog = (container: HTMLElement) =>
      act(async () => container.querySelector<HTMLElement>('[aria-label="Close"]')!.click());
    async function pasteList(container: HTMLElement, value: string) {
      const area = selectByLabel(container, "Paste from Excel or Google Sheets");
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          dom!.window.HTMLTextAreaElement.prototype,
          "value",
        )!.set!.call(area, value);
        area.dispatchEvent(new dom!.window.Event("input", { bubbles: true }));
      });
    }

    it("shows problems first, tidied IDs, details and unused columns, then loads real changes", async () => {
      const container = await openRoster();
      await uploadRoster(
        container,
        "list.csv",
        Buffer.from(
          "Student No.,Full Name,Degree Program,Yr Level,Section\n" +
            "22190001,Ana Go,BSEd,2,A\n19-00412,Older Style,,,A\n" +
            "23190002,Leo Uy,BEEd,3,B\n3100241,Wrong Shape,BEEd,3,B",
        ),
      );
      expect(status(container)).toBe("1 added, 1 edited, 1 unchanged, 1 to fix.");
      expect(container.ownerDocument.activeElement).toBe(
        container.querySelector(".rg-import .rg-result"),
      );
      expect(container.textContent).toContain("Not used: Section.");
      const problem = "! Use the format 23-1-00241: year, semester, number.";
      expect(preview(container)).toEqual([
        ["3100241", "Wrong Shape", "BEEd", "3", problem],
        ["22-1-90001", "Ana Go", "BSEd", "2", "Edited"],
        ["23-1-90002", "Leo Uy", "BEEd", "3", "Added"],
        ["19-00412", "Older Style", "—", "—", "Unchanged"],
      ]);
      await act(async () => button(container, "Load 3 changes").click());
      const edited = container.querySelector('[role=grid] [data-state="Edited"]');
      expect(edited?.querySelector('[data-column="year"]')?.textContent).toBe("2");
      expect(button(container, "Review and save (3)")).toBeDefined();
      expect(button(container, "Next problem (1)")).toBeDefined();
    });

    it("lets the officer pick Program and Year when the headings are unknown", async () => {
      const container = await openRoster();
      await uploadRoster(
        container,
        "list.csv",
        Buffer.from("Student ID,Name,Field,Stage\n23-1-90002,Leo Uy,Education,Third"),
      );
      expect(container.textContent).toContain("Not used: Field, Stage.");
      await choose(container, "Program column", "2");
      await choose(container, "Year column", "2");
      expect(alertText(container)).toContain("Choose a different column");
      expect(button(container, "Load 1 change").disabled).toBe(true);
      await choose(container, "Year column", "3");
      expect(container.textContent).not.toContain("Not used:");
      expect(preview(container)).toEqual([["23-1-90002", "Leo Uy", "Education", "Third", "Added"]]);
      expect(button(container, "Load 1 change").disabled).toBe(false);
    });

    it("says when there is nothing to load and names left-out rows", async () => {
      const container = await openRoster();
      await uploadRoster(
        container,
        "list.csv",
        Buffer.from("Student ID,Name,Program,Year\n22-1-90001,Ana Go,BSEd,1\n,,Total,1"),
      );
      expect(status(container)).toBe(
        "1 unchanged. 1 saved student not in this list stays unchanged.",
      );
      expect(container.textContent).toContain("Left out: 1 row without an ID or name.");
      expect(button(container, "Nothing to load").disabled).toBe(true);
    });

    it("previews a pasted list the same way and keeps what was typed after a mistake", async () => {
      const container = await openRoster();
      await openImport(container);
      expect(container.textContent).toContain("Student ID, Name, Program, Year");
      await pasteList(container, '23190002\t"Leo');
      expect(alertText(container)).toContain("Close the quotation mark");
      expect(maybeButton(container, "Nothing to load")).toBeUndefined();
      await pasteList(container, "23190002\tLeo Uy\tEducation\t3");
      expect(preview(container)).toEqual([["23-1-90002", "Leo Uy", "Education", "3", "Added"]]);
      await act(async () => button(container, "Load 1 change").click());
      expect(container.querySelector("[role=grid] [data-state=Added]")?.textContent).toContain(
        "Education",
      );
      await key(container, "z", { ctrlKey: true });
      expect(container.querySelector("[role=grid] [data-state=Added]")).toBeNull();
    });

    it("never drops earlier unsaved students when another list is loaded", async () => {
      const container = await openRoster();
      await paste(container, "23-1-90005\tTyped Student");
      await uploadRoster(container, "list.csv", Buffer.from("ID,Name\n23-1-90002,Leo Uy"));
      await act(async () => button(container, "Load 1 change").click());
      expect(container.querySelectorAll("[role=grid] .rg-line[data-state=Added]")).toHaveLength(2);
    });

    it("explains a wrong or empty file and lets the officer choose again", async () => {
      const container = await openRoster();
      await openImport(container);
      const input = inputByLabel(container, "Import Excel (.xlsx) or CSV file");
      for (const [name, message] of [
        ["old.xls", "Save this older Excel file as .xlsx or .csv"],
        ["photo.png", "Choose an Excel (.xlsx) or CSV (.csv) file."],
      ]) {
        let files = [new File(["x"], name)];
        Object.defineProperty(input, "files", { configurable: true, get: () => files });
        // A browser empties the selection when the value is cleared.
        vi.spyOn(input, "value", "set").mockImplementation(() => {
          files = [];
        });
        await act(async () =>
          input.dispatchEvent(new dom!.window.Event("change", { bubbles: true })),
        );
        expect(alertText(container)).toContain(message);
      }
      await closeDialog(container);
      await uploadRoster(container, "empty.csv", Buffer.from(""));
      expect(alertText(container)).toContain("empty");
      expect(button(container, "Choose file").disabled).toBe(false);
    });

    it("accepts a dropped file and shows the drop state", async () => {
      const container = await openRoster();
      await openImport(container);
      const input = inputByLabel(container, "Import Excel (.xlsx) or CSV file");
      const file = new File(["ID,Name\n23-1-90002,Leo Uy"], "dropped.csv");
      Object.defineProperty(input, "files", { configurable: true, writable: true, value: [] });
      vi.stubGlobal(
        "DataTransfer",
        class {
          files: File[] = [];
          items = { add: (item: File) => this.files.push(item) };
        },
      );
      vi.stubGlobal("Event", dom!.window.Event);
      const zone = container.querySelector(".admin-kit-file-dropzone")!;
      const drag = (type: string) => {
        const event = new dom!.window.Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "dataTransfer", { value: { files: [file] } });
        zone.dispatchEvent(event);
      };
      await act(async () => drag("dragover"));
      expect(zone.classList.contains("is-dragging")).toBe(true);
      await act(async () => {
        drag("drop");
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(container.querySelector(".rg-file")?.textContent).toContain("dropped.csv");
      expect(button(container, "Load 1 change").disabled).toBe(false);
    });

    it("keeps a 5,000-row file light, with its one problem on the first page", async () => {
      const container = await openRoster();
      const lines = Array.from(
        { length: 5000 },
        (_, i) => `${i === 1999 ? "bad id" : "24-1-" + (10001 + i)},Student ${i + 1},BSEd,2`,
      );
      await uploadRoster(
        container,
        "big.csv",
        Buffer.from("Student ID,Name,Program,Year\n" + lines.join("\n")),
      );
      expect(status(container)).toContain("1,999 added, 1 to fix.");
      expect(preview(container)).toHaveLength(25);
      expect(preview(container)[0][0]).toBe("bad id");
      expect(container.textContent).toContain("Page 1 of 80");
      expect(button(container, "Load 2,000 changes").disabled).toBe(false);
    });

    it("refuses more than 5,000 rows without a partial preview", async () => {
      const container = await openRoster();
      const lines = Array.from({ length: 5001 }, (_, i) => `24-1-${10001 + i},Student`);
      await uploadRoster(container, "big.csv", Buffer.from("ID,Name\n" + lines.join("\n")));
      expect(alertText(container)).toContain("more than 5,000 rows");
      expect(preview(container)).toEqual([]);
      expect(button(container, "Nothing to load").disabled).toBe(true);
    });

    it("hides details an older database cannot keep, and names them as unused", async () => {
      const container = await openRoster(false);
      await openImport(container);
      expect(container.querySelector(".rg-import code")?.textContent).toMatch(
        /^student_id,name,source_note/,
      );
      await closeDialog(container);
      await uploadRoster(
        container,
        "list.csv",
        Buffer.from("ID,Name,Program,Year\n22-1-90001,Ana Go,BSEd,2\n23-1-90002,Leo Uy,BEEd,1"),
      );
      expect(container.textContent).toContain("Not used: Program, Year.");
      expect(preview(container)).toEqual([
        ["23-1-90002", "Leo Uy", "Added"],
        ["22-1-90001", "Ana Go", "Unchanged"],
      ]);
      expect(
        [...container.querySelectorAll("label")].some((el) => el.textContent === "Year column"),
      ).toBe(false);
    });
  });
  it("sends an officer to a council admin when an ID has another verified name", async () => {
    const send = vi.fn(async (_url: unknown, init?: RequestInit) =>
      JSON.parse(String(init?.body)).action === "preview_roster"
        ? payload({
            sourceDigest: stageDigest,
            candidateCount: 0,
            unresolvedCount: 1,
            reviewed: [{ row: 1, status: "needs_review", problems: ["verified_name_conflict"] }],
          })
        : payload({
            termId: "term",
            templateId: "template",
            termLabel: "Sample",
            roster: { revision: 1, identities: [], memberships: [], profiles: {} },
          }),
    );
    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);
    await paste(container, "23-1-90004\tÑa");
    await act(async () => button(container, "Review and save (1)").click());
    expect(container.textContent).toContain("ask a council admin to add this student");
    expect(container.textContent).not.toContain("Same student, use this name");
    expect(inputByLabel(container, "Exclude from this save")).toBeDefined();
  });

  it("requires explicit confirmation for an earlier verified name and releases only an unapplied review", async () => {
    let handle = "";
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      if (request.action === "preview_roster") {
        const decision = request.input.resolutions[0];
        if (decision)
          expect(decision).toMatchObject({
            row: 1,
            action: "same_student",
            reason: "Checked registration",
          });
        return payload({
          sourceDigest: stageDigest,
          candidateCount: decision ? 1 : 0,
          unresolvedCount: decision ? 0 : 1,
          reviewed: [
            {
              row: 1,
              status: decision ? "new_id_candidate" : "needs_review",
              problems: decision ? [] : ["verified_name_conflict"],
            },
          ],
        });
      }
      if (request.action === "stage_roster") {
        handle = request.handle;
        return Response.json({ error: "Connection dropped" }, { status: 503 });
      }
      if (request.action === "inspect_roster")
        return payload({
          handle,
          status: "review",
          digest: stageDigest,
          rows: [
            {
              sourceRow: 1,
              studentId: "23-1-90004",
              name: "Ña",
              profile: { name: "Ña", program: "", year: "", archived: false },
            },
          ],
          confirmationAllowed: true,
        });
      if (request.action === "abandon_roster") {
        expect(request).toMatchObject({ handle, digest: stageDigest });
        return payload({ status: "expired" });
      }
      return payload({
        termId: "term",
        templateId: "template",
        termLabel: "Sample",
        roster: { revision: 1, identities: [], memberships: [], profiles: {} },
      });
    });
    const win = await mountInJsdom(send);
    const container = await renderMounted(
      createElement(
        AdminIdentityProvider,
        { identity: { displayName: "", email: "", isSuperAdmin: true } },
        createElement(StudentRosterSection),
      ),
      win,
    );
    await paste(container, "23-1-90004\tÑa");
    await act(async () => button(container, "Review and save (1)").click());
    await setInputValue(inputByLabel(container, "Source note"), "Verified list");
    expect(container.textContent).toContain(
      "This ID was verified earlier under a different name. Check the ID.",
    );
    await act(async () => inputByLabel(container, "Same student, use this name").click());
    expect(button(container, "Check corrections").disabled).toBe(true);
    await setInputValue(inputByLabel(container, "Reason"), "Checked registration");
    await act(async () => button(container, "Check corrections").click());
    await act(async () => inputByLabel(container, "I checked the exact student IDs").click());
    await act(async () => button(container, "Save").click());
    expect(locked(container)).toBe(true);
    expect(maybeButton(container, "Go back to editing")).toBeUndefined();
    await act(async () => button(container, "Check save result").click());
    await act(async () => button(container, "Go back to editing").click());
    expect(locked(container)).toBe(false);
    expect(cell(container, 1, "name").textContent).toBe("Ña");
    expect(JSON.parse(win.sessionStorage.getItem("fte-roster-setup:" + sessionKey)!)).toEqual({
      dismissedHandles: [handle],
    });
    const leaving = () => win.dispatchEvent(new win.Event("beforeunload", { cancelable: true }));
    expect(leaving()).toBe(false);
    await act(async () => container.querySelector<HTMLElement>('[aria-label="Undo"]')!.click());
    expect(leaving()).toBe(true);
    expect(
      send.mock.calls.some(
        ([, init]) => JSON.parse(String(init?.body)).action === "confirm_roster",
      ),
    ).toBe(false);
  });
  it.each([400, 409, 503])(
    "preserves pasted work on stage HTTP %s and locks only uncertain results",
    async (status) => {
      const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body));
        if (request.action === "stage_roster")
          return Response.json({ error: "Review this roster." }, { status });
        if (request.action === "preview_roster")
          return payload({ sourceDigest: stageDigest, unresolvedCount: 0, candidateCount: 1 });
        return payload({
          termId: "term",
          templateId: "template",
          termLabel: "Sample",
          roster: { revision: 1, identities: [], memberships: [] },
        });
      });
      const win = await mountInJsdom(send);
      const container = await renderMounted(createElement(StudentRosterSection), win);
      await paste(container, "23-1-90001\tExample");
      await approve(container);
      await act(async () => button(container, "Save").click());
      expect(container.querySelector("[data-state=Added]")?.textContent).toContain("Example");
      expect(locked(container)).toBe(status === 503);
      const recovery = JSON.parse(win.sessionStorage.getItem("fte-roster-setup:" + sessionKey)!);
      expect(recovery.pending).toBe(status === 503 ? "roster" : undefined);
      expect(send).toHaveBeenCalledTimes(3);
    },
  );

  it("requires a reason, clears decisions on conflict and never attests in preview", async () => {
    let conflict = false;
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      if (request.action === "preview_roster") {
        expect(request.attestations).toBeUndefined();
        if (conflict) {
          conflict = false;
          return Response.json({ error: "Changed" }, { status: 409 });
        }
        return payload({
          sourceDigest: stageDigest,
          unresolvedCount: 1,
          candidateCount: 0,
          reviewed: [{ row: 1, status: "needs_review", problems: ["missing_id"] }],
        });
      }
      return payload({
        termId: "term",
        templateId: "template",
        termLabel: "Sample",
        roster: { revision: 1, identities: [], memberships: [] },
      });
    });
    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);
    await paste(container, "\tPeña");
    await act(async () => button(container, "Next problem (1)").click());
    expect(container.querySelector("[role=grid]")?.getAttribute("aria-activedescendant")).toBe(
      cell(container, 1, "studentId").id,
    );
    await act(async () => button(container, "Review and save (1)").click());
    expect(button(container, "Save").disabled).toBe(true);
    await setInputValue(inputByLabel(container, "Correct student ID"), "23-1-90002");
    expect(button(container, "Check corrections").disabled).toBe(true);
    await setInputValue(inputByLabel(container, "Reason"), "Typo");
    await act(async () => button(container, "Back to roster").click());
    await act(async () => button(container, "Review and save (1)").click());
    expect(inputByLabel(container, "Reason").value).toBe("Typo");
    expect(inputByLabel(container, "Correct student ID").value).toBe("23-1-90002");
    conflict = true;
    await act(async () => button(container, "Check corrections").click());
    await act(async () => button(container, "Review and save (1)").click());
    expect(JSON.parse(String(send.mock.calls.at(-1)![1]?.body)).input.resolutions).toEqual([]);
    expect(inputByLabel(container, "Correct student ID").value).toBe("");
  });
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
      ["23-1-90001", "23-1-90002", "Dela Cruz", "Juan"],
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
    expect(container.textContent).toContain("Not used: Alternate ID.");
    await choose(container, "Student ID column", "1");
    expect(container.textContent).toContain("Not used: Student ID.");
    await act(async () => button(container, "Load 1 change").click());
    expect(cell(container, 1, "studentId").querySelector("span")?.textContent).toBe("23-1-90002");
    expect(cell(container, 1, "name").querySelector("span")?.textContent).toBe("Dela Cruz, Juan");
  });

  it("keeps the loaded batch through confirmation after selecting the next batch in a 2,001-row CSV", async () => {
    let pendingHandles: string[] = [];
    const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.action === "preview_roster") {
        return payload({ sourceDigest: stageDigest, unresolvedCount: 0, candidateCount: 2000 });
      }
      if (body.action === "stage_roster") {
        return payload({
          status: "review",
          handle: body.handle,
          digest: stageDigest,
          confirmationAllowed: true,
          rows: body.input.rows.map((row: object, index: number) => ({
            ...row,
            sourceRow: index + 1,
          })),
        });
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
      ...Array.from({ length: 2001 }, (_, index) => `23-1-${90001 + index},Student ${index + 1}`),
    ].join("\n");
    await uploadRoster(container, "students.csv", Buffer.from(csv));

    const batchSelect = () => selectByLabel(container, "Batch");
    expect([...batchSelect().options].map((option) => option.textContent)).toEqual([
      "Batch 1 (rows 1–2,000)",
      "Batch 2 (row 2,001)",
    ]);
    await act(async () => button(container, "Load 2,000 changes").click());
    expect(cell(container, 1, "studentId").querySelector("span")?.textContent).toBe("23-1-90001");
    expect(container.querySelector("[role=grid]")?.getAttribute("aria-rowcount")).toBe("2002");

    await openImport(container);
    await choose(container, "Batch", "1");
    expect(batchSelect().selectedOptions[0].textContent).toBe("Batch 2 (row 2,001)");
    await act(async () => container.querySelector<HTMLElement>('[aria-label="Close"]')!.click());
    expect(container.textContent).toContain("Loaded batch: Batch 1 (rows 1–2,000)");
    expect(cell(container, 1, "studentId").querySelector("span")?.textContent).toBe("23-1-90001");

    await approve(container, 2000);
    await act(async () => button(container, "Save").click());
    const requests = send.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    const preview = requests.find((request) => request.action === "preview_roster");
    const stage = requests.find((request) => request.action === "stage_roster");
    const confirmation = requests.find((request) => request.action === "confirm_roster");
    expect(preview.input.rows).toHaveLength(2000);
    expect(preview.input.rows.at(-1).studentId).toBe("23-1-92000");
    expect(stage.input.rows).toEqual(preview.input.rows);
    expect(confirmation).toMatchObject({ handle: stage.handle, digest: stageDigest });
    const receipt = container.querySelector('[aria-label="Saved changes"]');
    expect(receipt?.textContent).toContain("Batch 1 (rows 1–2,000)");
    expect(receipt?.textContent).not.toContain("Batch 2");

    await act(async () => button(container, "Done").click());
    const loadSecond = () => button(container, "Load 1 change");
    await openImport(container);
    await act(async () => loadSecond().click());
    const status = container.querySelector(".rg-work");
    expect(status?.textContent).toContain("Batch 2 (row 2,001)");
    await openImport(container);
    expect(button(container, "Nothing to load").disabled).toBe(true);
    await act(async () => container.querySelector<HTMLElement>('[aria-label="Close"]')!.click());
    expect(cell(container, 1, "studentId").querySelector("span")?.textContent).toBe("23-1-92001");
    expect(locked(container)).toBe(false);

    await key(container, "ArrowDown");
    await key(container, "ArrowRight");
    await key(container, "F2");
    await setInputValue(container.querySelector("[role=grid] input")!, "Edited student");
    await key(container, "Enter");
    expect(container.textContent).not.toContain("Loaded batch:");
    await openImport(container);
    expect(button(container, "Nothing to load").disabled).toBe(true);
    expect(container.textContent).toContain("1 student here has unsaved details that differ");
    await act(async () => inputByLabel(container, "Replace my unsaved details").click());
    await act(async () => loadSecond().click());
    expect(container.querySelectorAll("[role=grid] [data-state=Added]")).toHaveLength(1);
    expect(cell(container, 1, "name").querySelector("span")?.textContent).toBe("Student 2001");
    expect(container.textContent).not.toContain("Loaded batch:");
    pendingHandles = [secondRosterUuid];
    await refresh(container);
    expect(locked(container)).toBe(true);
    await act(async () => button(container, "Check save result").click());
    const recoveredReceipt = container.querySelector('[aria-label="Saved changes"]');
    expect(recoveredReceipt?.getAttribute("data-revision")).toBe("2");
    expect(recoveredReceipt?.textContent).not.toContain("From file:");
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
            rows: [{ sourceRow: 1, studentId: "23-1-90010", name: "Synthetic Stalled" }],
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
            rows: [{ sourceRow: 1, studentId: "23-1-90010", name: "Synthetic Stalled" }],
            confirmationAllowed: true,
          });
        }
        throw Error(`Unexpected synthetic action: ${action}`);
      });

      const win = await mountInJsdom(send);
      const container = await renderMounted(createElement(StudentRosterSection), win);

      await paste(container, "23-1-90010\tSynthetic Stalled");
      await approve(container);
      vi.useFakeTimers();
      await act(async () => button(container, "Save").click());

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

      expect(locked(container)).toBe(true);
      expect(button(container, "Check save result").disabled).toBe(false);

      await act(async () => button(container, "Check save result").click());

      expect(JSON.parse(String(send.mock.calls[3][1]?.body))).toMatchObject({
        action: "inspect_roster",
        sessionKey,
        handle: stored.rosterHandle,
      });
      expect(container.textContent).toContain("Row 1: Synthetic Stalled · 23-1-90010");
      expect(inputByLabel(container, "I checked these students").disabled).toBe(false);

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

    const rosterLink = container.querySelector('a[href="/admin/roster"]');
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
          rows: [{ sourceRow: 1, studentId: "23-1-90099", name: "Legacy Pending Student" }],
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
            identities: [{ studentId: "23-1-90099", name: "Legacy Pending Student" }],
            memberships: [{ termId: "term", studentId: "23-1-90099" }],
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
    expect(locked(container)).toBe(true);
    expect(button(container, "Check save result").disabled).toBe(false);

    await act(async () => button(container, "Check save result").click());
    expect(container.textContent).toContain("Row 1: Legacy Pending Student · 23-1-90099");

    await act(async () => inputByLabel(container, "I checked these students").click());
    await act(async () => button(container, "Save these changes").click());

    expect(actions).toEqual(["bootstrap", "inspect_roster", "confirm_roster", "reload"]);
    expect(container.querySelector("[data-revision]")?.getAttribute("data-revision")).toBe("2");
    expect(container.querySelectorAll("[data-row^=saved-]")).toHaveLength(1);
    expect(
      container.querySelector('[data-row="saved-23-1-90099"] [data-column=name]')?.textContent,
    ).toContain("Legacy Pending Student");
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
          rows: [{ sourceRow: 1, studentId: "23-1-90050", name: "Adopted Student" }],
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
    expect(button(container, "Check save result").disabled).toBe(false);
    await act(async () => button(container, "Check save result").click());
    expect(container.textContent).toContain("Row 1: Adopted Student · 23-1-90050");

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

  it("never requests students for an account without operator access", async () => {
    const send = vi.fn();
    const win = await mountInJsdom(send);
    const unauthorized = await renderMounted(
      createElement(
        PageTitleProvider,
        null,
        createElement(TitleProbe),
        createElement(StudentRosterSection, { operatorAuthorized: false }),
      ),
      win,
    );
    expect(send).not.toHaveBeenCalled();
    expect(unauthorized.textContent).toContain(
      "This account does not have access to manage the student roster for this term",
    );
    expect(unauthorized.querySelector("a")).toBeNull();
    expect(unauthorized.querySelector('[data-testid="page-title"]')?.textContent).toBe(
      "Student roster||",
    );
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

    // 1. status === "unknown" -> "Dismiss unfinished save"
    const unknownContainer = await renderMounted(createElement(StudentRosterSection), win);
    await act(async () => button(unknownContainer, "Check save result").click());
    await act(async () => button(unknownContainer, "Dismiss unfinished save").click());
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      dismissedHandles: [rosterUuid],
    });
    expect(locked(unknownContainer)).toBe(false);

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

    await act(async () => button(expiredContainer, "Check save result").click());
    expect(inspectedHandles).toEqual([rosterUuid]);
    await act(async () => button(expiredContainer, "Dismiss expired save").click());

    // Immediately advances to pendingHandles[1] and records dismissed handle
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
      dismissedHandles: [rosterUuid],
    });
    expect(locked(expiredContainer)).toBe(true);

    // Remount while bootstrap still returns both handles -> keeps secondRosterUuid active and rosterUuid dismissed
    await act(async () => root?.unmount());
    root = undefined;
    expiredContainer = await renderMounted(createElement(StudentRosterSection), win);
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: secondRosterUuid,
      pending: "roster",
      dismissedHandles: [rosterUuid],
    });

    await act(async () => button(expiredContainer, "Check save result").click());
    expect(inspectedHandles).toEqual([rosterUuid, secondRosterUuid]);
    await act(async () => button(expiredContainer, "Dismiss expired save").click());
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      dismissedHandles: [rosterUuid, secondRosterUuid],
    });
    expect(locked(expiredContainer)).toBe(false);

    // Reload and remount do not re-adopt dismissed handles
    await refresh(expiredContainer);
    expect(locked(expiredContainer)).toBe(false);
    await act(async () => root?.unmount());
    root = undefined;
    expiredContainer = await renderMounted(createElement(StudentRosterSection), win);
    expect(locked(expiredContainer)).toBe(false);
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      dismissedHandles: [rosterUuid, secondRosterUuid],
    });

    // 3. status === "pending" -> non-dismissible lock; Refresh list & remount never admit a second import
    await act(async () => root?.unmount());
    root = undefined;
    win.sessionStorage.clear();
    inspectedHandles.length = 0;
    mode = "pending-pair";

    let pendingContainer = await renderMounted(createElement(StudentRosterSection), win);
    await act(async () => button(pendingContainer, "Check save result").click());
    expect(inspectedHandles).toEqual([rosterUuid]);
    expect(maybeButton(pendingContainer, "Clear unconfirmed handle")).toBeUndefined();
    expect(
      [...pendingContainer.querySelectorAll("label")].some((el) =>
        el.textContent?.includes("confirm clearing this unconfirmed handle"),
      ),
    ).toBe(false);
    expect(
      pendingContainer.querySelector('section[aria-label="Unfinished save"]')?.textContent,
    ).toContain("The server is still working on this. Check again before trying anything else.");
    expect(locked(pendingContainer)).toBe(true);
    expect(locked(pendingContainer)).toBe(true);
    expect(maybeButton(pendingContainer, "Stage roster for review")).toBeUndefined();
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });

    // Refresh list keeps the pending handle locked and retains storage
    await refresh(pendingContainer);
    expect(locked(pendingContainer)).toBe(true);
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
    expect(locked(pendingContainer)).toBe(true);
    expect(maybeButton(pendingContainer, "Clear unconfirmed handle")).toBeUndefined();
    expect(maybeButton(pendingContainer, "Stage roster for review")).toBeUndefined();
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: rosterUuid,
      pending: "roster",
    });
  });

  it("handles confirm_roster timeout -> inspect_roster applied -> automatic reload, Done, Refresh list, and storage unavailability fail-closed", async () => {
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
              input: { name: "Timed Out Confirm", studentId: "23-1-90030" },
              normalizedId: "23-1-90030",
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
          rows: [{ sourceRow: 1, studentId: "23-1-90030", name: "Timed Out Confirm" }],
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
                  identities: [{ studentId: "23-1-90030", name: "Timed Out Confirm" }],
                  memberships: [{ termId: "term", studentId: "23-1-90030" }],
                }
              : {
                  revision: 6,
                  identities: [
                    { studentId: "23-1-90030", name: "Timed Out Confirm" },
                    { studentId: "23-1-90031", name: "Reloaded Student" },
                  ],
                  memberships: [
                    { termId: "term", studentId: "23-1-90030" },
                    { termId: "term", studentId: "23-1-90031" },
                  ],
                },
          pendingHandles: [],
        });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await mountInJsdom(send);
    const container = await renderMounted(createElement(StudentRosterSection), win);

    await paste(container, "23-1-90030\tTimed Out Confirm");
    await approve(container);
    vi.useFakeTimers();

    await act(async () => button(container, "Save").click());

    await act(async () => vi.advanceTimersByTime(15_001));

    const rosterKey = `fte-roster-setup:${sessionKey}`;
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: stagedHandle,
      pending: "roster",
    });
    expect(button(container, "Save these changes").disabled).toBe(true);
    expect(button(container, "Check save result").disabled).toBe(false);

    await act(async () => button(container, "Check save result").click());
    expect(reloadCount).toBe(1);
    expect(container.textContent).toContain("Changes saved");
    expect(container.querySelector("[data-revision]")?.getAttribute("data-revision")).toBe("5");
    expect(
      container.querySelector('[data-row="saved-23-1-90030"] [data-column=name]')?.textContent,
    ).toContain("Timed Out Confirm");
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({});

    await act(async () => settleLateConfirm());
    expect(confirmCalls).toBe(1);

    vi.useRealTimers();

    // Done resets applied receipt and form state
    await act(async () => button(container, "Done").click());
    expect(container.textContent).not.toContain("Changes saved");
    expect(container.querySelector("[data-state=Added]")).toBeNull();
    expect(maybeButton(container, "Edit source rows")).toBeUndefined();

    // Refresh list manually triggers reload
    await refresh(container);
    expect(reloadCount).toBe(2);
    expect(container.querySelector("[data-revision]")?.getAttribute("data-revision")).toBe("6");
    expect(
      container.querySelector('[data-row="saved-23-1-90031"] [data-column=name]')?.textContent,
    ).toContain("Reloaded Student");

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
    expect(locked(failedStorageContainer)).toBe(true);
    expect(locked(failedStorageContainer)).toBe(true);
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
          studentIds: ["23-1-90001"],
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
    expect(zeroContainer.querySelector('a[href="/admin/roster"]')).not.toBeNull();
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

  it("keeps delayed stage_roster (503) non-dismissible across remount and Refresh list until server resolves to expired", async () => {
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
              input: { name: "Delayed Stage Student", studentId: "23-1-90071" },
              normalizedId: "23-1-90071",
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

    await paste(container, "23-1-90071\tDelayed Stage Student");
    await approve(container);

    await act(async () => button(container, "Save").click());

    expect(stageCalls).toBe(1);
    expect(locked(container)).toBe(true);
    expect(JSON.parse(win.sessionStorage.getItem(rosterKey)!)).toEqual({
      rosterHandle: serverHandle,
      pending: "roster",
    });

    // Remount while server still reports pending
    await act(async () => root?.unmount());
    root = undefined;
    container = await renderMounted(createElement(StudentRosterSection), win);

    await act(async () => button(container, "Check save result").click());
    expect(maybeButton(container, "Clear unconfirmed handle")).toBeUndefined();
    expect(locked(container)).toBe(true);
    expect(maybeButton(container, "Stage roster for review")).toBeUndefined();

    await refresh(container);
    expect(locked(container)).toBe(true);
    expect(stageCalls).toBe(1);

    // Server resolves handle to expired -> dismissal becomes possible
    serverStatus = "expired";
    await act(async () => button(container, "Check save result").click());
    await act(async () => button(container, "Dismiss expired save").click());
    expect(locked(container)).toBe(false);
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
                identities: [{ studentId: "23-1-90072", name: "Delayed Confirm Student" }],
                memberships: [{ termId: "term", studentId: "23-1-90072" }],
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
              input: { name: "Delayed Confirm Student", studentId: "23-1-90072" },
              normalizedId: "23-1-90072",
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
          rows: [{ sourceRow: 1, studentId: "23-1-90072", name: "Delayed Confirm Student" }],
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

    await paste(container, "23-1-90072\tDelayed Confirm Student");
    await approve(container);
    vi.useFakeTimers();

    await act(async () => button(container, "Save").click());

    await act(async () => vi.advanceTimersByTime(15_001));
    vi.useRealTimers();

    expect(stageCalls).toBe(1);
    expect(confirmCalls).toBe(1);
    expect(locked(container)).toBe(true);

    // Remount while confirm_roster remains pending on the server
    await act(async () => root?.unmount());
    root = undefined;
    container = await renderMounted(createElement(StudentRosterSection), win);

    await act(async () => button(container, "Check save result").click());
    expect(maybeButton(container, "Clear unconfirmed handle")).toBeUndefined();
    expect(locked(container)).toBe(true);
    expect(maybeButton(container, "Save these changes")).toBeUndefined();

    await refresh(container);
    expect(locked(container)).toBe(true);
    expect(stageCalls).toBe(1);
    expect(confirmCalls).toBe(1);

    // Server resolves confirm to applied
    serverStatus = "applied";
    await act(async () => button(container, "Check save result").click());
    await act(async () => settleConfirm());
    expect(container.textContent).toContain("Changes saved");
    expect(
      container.querySelector('[data-row="saved-23-1-90072"] [data-column=name]')?.textContent,
    ).toContain("Delayed Confirm Student");
    expect(locked(container)).toBe(false);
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
      expect(locked(container), rawBytes).toBe(true);
      expect(locked(container), rawBytes).toBe(true);
      expect(container.querySelector('[role="alert"]')?.textContent, rawBytes).toContain(
        "Browser storage is unavailable. Reload or use a standard browser window to save changes.",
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
      expect(locked(container), rawBytes).toBe(false);
      expect(locked(container), rawBytes).toBe(false);
      expect(container.querySelector('[role="alert"]'), rawBytes).toBeNull();
      expect(win.sessionStorage.getItem(legacyKey), rawBytes).toBe(rawBytes);
      await act(async () => root?.unmount());
      root = undefined;
    }
  });
});
