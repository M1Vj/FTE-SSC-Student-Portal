import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
vi.mock("server-only", () => ({}));
import {
  ClearanceOperatorSetup,
  readOperatorRecovery,
  writeOperatorRecovery,
  rosterRecoveryResolved,
} from "../src/components/admin/clearance/operator-setup";
import { projectConfigurationEnvelope } from "../src/domain/clearance-configuration";

const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
let dom: { window: Window & typeof globalThis } | undefined;
let root: Root | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  dom = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const id = "00000000-0000-4000-8000-000000000001";
function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };
}
describe("operator original-operation recovery", () => {
  it("round trips only original IDs and pending kind, independently by session scope", () => {
    const s = storage();
    const value = { rosterHandle: id, pending: "roster" as const };
    writeOperatorRecovery(s, "session-term-a", value);
    expect(readOperatorRecovery(s, "session-term-a")).toEqual(value);
    expect(readOperatorRecovery(s, "session-term-b")).toEqual({});
  });
  it.each([
    null,
    [],
    { studentName: "private" },
    { pending: "roster" },
    { pending: "initialization" },
    { initId: "invalid" },
    { pending: "retry" },
  ])("rejects malformed record %j", (v) => {
    const s = storage();
    s.setItem("key", JSON.stringify(v));
    expect(() => readOperatorRecovery(s, "key")).toThrow();
  });
  it("requires successful storage write and exact readback before mutation can proceed", () => {
    expect(() =>
      writeOperatorRecovery({ getItem: () => null, setItem: () => {} }, "k", { initId: id }),
    ).toThrow();
    expect(() =>
      writeOperatorRecovery(
        {
          getItem: () => null,
          setItem: () => {
            throw Error("quota");
          },
        },
        "k",
        { initId: id },
      ),
    ).toThrow();
  });
  it("unlocks explicit confirmation after authoritative staged recovery, never unknown or pending", () => {
    expect(
      rosterRecoveryResolved({ handle: id, status: "review", confirmationAllowed: true }),
    ).toBe(true);
    expect(rosterRecoveryResolved({ handle: id, status: "applied" })).toBe(true);
    for (const status of ["pending", "unknown", "applying", "staged"])
      expect(rosterRecoveryResolved({ handle: id, status })).toBe(false);
  });
});

describe.skipIf(!jsdomModule)(
  "mounted operator setup stale-plan invalidation and unknown recovery clearing",
  () => {
    const sessionKey = "a".repeat(64);
    const digest1 = "b".repeat(64);
    const digest2 = "c".repeat(64);
    const payload = (result: unknown) =>
      new Response(JSON.stringify({ sessionKey, result }), {
        headers: { "Content-Type": "application/json" },
      });

    async function setupDom(send: typeof fetch) {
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

    async function renderSetup(win: Window & typeof globalThis) {
      const { createRoot } = await import("react-dom/client");
      const container = win.document.createElement("div");
      win.document.body.append(container);
      root = createRoot(container);
      await act(async () => root!.render(createElement(ClearanceOperatorSetup)));
      return container;
    }

    const button = (container: HTMLElement, label: string) => {
      const found = [...container.querySelectorAll("button")].find(
        (el) => el.textContent?.trim() === label,
      );
      expect(found, `Expected button "${label}"`).toBeDefined();
      return found!;
    };
    const maybeButton = (container: HTMLElement, label: string) =>
      [...container.querySelectorAll("button")].find((el) => el.textContent?.trim() === label);
    const checkboxByLabel = (container: HTMLElement, text: string) => {
      const label = [...container.querySelectorAll("label")].find((el) =>
        el.textContent?.includes(text),
      );
      expect(label, `Expected checkbox label containing "${text}"`).toBeDefined();
      return label!.querySelector("input")!;
    };

    const envelope = projectConfigurationEnvelope({
      templateId: "template",
      termId: "term",
      revision: 1,
      term: "Synthetic term",
      applicableGroups: ["All verified students imported for this term"],
      requirements: [
        {
          id: "req-1",
          label: "Manual clearance",
          kind: "manual",
          sourceId: "paper",
          manualVerification: true,
          verificationGuidance: "Check signed slip",
        },
      ],
      signoffRoles: ["president"],
    });

    it("invalidates stale plan, confirmInit, and initDone across reload and publish_configuration", async () => {
      let activeRevision = 1;
      let activeDigest = digest1;
      const publishedPayloads: Record<string, unknown>[] = [];

      const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const action = String(body.action);
        if (action === "bootstrap" || action === "reload") {
          return payload({
            termId: "term",
            templateId: "template",
            termLabel: "Synthetic term",
            rosterSummary: { revision: 1, verifiedStudentCount: 1 },
            sourceCatalog: { payments: [], attendance: [] },
            configuration: {
              versions: [
                {
                  revision: 1,
                  digest: digest1,
                  actor: "primary:00000000-0000-4000-8000-000000000071",
                  draft: envelope,
                },
                {
                  revision: 2,
                  digest: digest2,
                  actor: "primary:00000000-0000-4000-8000-000000000071",
                  draft: envelope,
                },
              ],
              approvals: [
                {
                  revision: 1,
                  digest: digest1,
                  actor: "primary:00000000-0000-4000-8000-000000000071",
                },
                {
                  revision: 2,
                  digest: digest2,
                  actor: "primary:00000000-0000-4000-8000-000000000071",
                },
              ],
              active: { revision: activeRevision, digest: activeDigest },
              audit: [],
            },
          });
        }
        if (action === "publish_configuration") {
          publishedPayloads.push(body);
          activeRevision = Number(body.revision);
          activeDigest = String(body.approvedDigest);
          return payload({ active: { revision: activeRevision, digest: activeDigest } });
        }
        if (action === "plan_initialization") {
          return payload({
            termId: "term",
            templateId: "template",
            generation: 1,
            revision: activeRevision,
            digest: activeDigest,
            rosterRevision: 1,
            studentIds: ["26-0001"],
            template: envelope.template,
          });
        }
        if (action === "initialize") {
          return payload({ insertedCases: 1 });
        }
        throw Error(`Unexpected action: ${action}`);
      });

      const win = await setupDom(send);
      const container = await renderSetup(win);

      // 1. reload clears stale plan & confirmInit even when active digest is unchanged
      await act(async () => button(container, "Preview students").click());
      await act(async () => checkboxByLabel(container, "I checked these students").click());
      expect(button(container, "Create clearance records").disabled).toBe(false);

      await act(async () => button(container, "Reload saved setup").click());
      expect(maybeButton(container, "Create clearance records")).toBeUndefined();
      expect(button(container, "Preview students").disabled).toBe(false);

      // 2. initialize sets initDone; reload with same active digest keeps initDone, while publish_configuration resets initDone + plan + confirmInit
      await act(async () => button(container, "Preview students").click());
      expect(checkboxByLabel(container, "I checked these students").checked).toBe(false);
      await act(async () => checkboxByLabel(container, "I checked these students").click());
      await act(async () => button(container, "Create clearance records").click());
      expect(container.textContent).toContain("Clearance records are ready.");
      expect(button(container, "Preview students").disabled).toBe(true);

      await act(async () => button(container, "Reload saved setup").click());
      expect(container.textContent).toContain("Clearance records are ready.");
      expect(button(container, "Preview students").disabled).toBe(true);

      await act(async () =>
        checkboxByLabel(container, "Use approved version 2 for this term").click(),
      );
      await act(async () => button(container, "Make checklist live").click());
      expect(publishedPayloads).toHaveLength(1);
      expect(publishedPayloads[0]).toMatchObject({
        action: "publish_configuration",
        revision: 2,
        approvedDigest: digest2,
        expectedActiveDigest: digest1,
        confirmed: true,
      });
      expect(container.textContent).not.toContain("Clearance records are ready.");
      expect(maybeButton(container, "Create clearance records")).toBeUndefined();
      expect(button(container, "Preview students").disabled).toBe(false);

      // 3. reload when active digest changed externally also invalidates initDone
      await act(async () => button(container, "Preview students").click());
      await act(async () => checkboxByLabel(container, "I checked these students").click());
      await act(async () => button(container, "Create clearance records").click());
      expect(container.textContent).toContain("Clearance records are ready.");

      activeRevision = 1;
      activeDigest = digest1;
      await act(async () => button(container, "Reload saved setup").click());
      expect(container.textContent).not.toContain("Clearance records are ready.");
      expect(maybeButton(container, "Create clearance records")).toBeUndefined();
      expect(button(container, "Preview students").disabled).toBe(false);
    });

    it("keeps unknown recovery locked on pending and unlocks cleanly via checkbox + Clear unfinished request when recover_initialization returns status 'unknown'", async () => {
      let recoverAttempt = 0;
      let initializeCalls = 0;
      const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const action = String(body.action);
        if (action === "bootstrap") {
          return payload({
            termId: "term",
            templateId: "template",
            termLabel: "Synthetic term",
            rosterSummary: { revision: 1, verifiedStudentCount: 1 },
            sourceCatalog: { payments: [], attendance: [] },
            configuration: {
              versions: [],
              approvals: [],
              active: { revision: 1, digest: digest1 },
              audit: [],
            },
          });
        }
        if (action === "plan_initialization") {
          return payload({
            termId: "term",
            templateId: "template",
            generation: 1,
            revision: 1,
            digest: digest1,
            rosterRevision: 1,
            studentIds: ["26-0001"],
            template: envelope.template,
          });
        }
        if (action === "initialize") {
          initializeCalls++;
          return new Promise<Response>(() => {});
        }
        if (action === "recover_initialization") {
          recoverAttempt++;
          return payload({ status: recoverAttempt === 1 ? "pending" : "unknown" });
        }
        throw Error(`Unexpected action: ${action}`);
      });

      const win = await setupDom(send);
      const clearanceKey = `fte-clearance-setup:${sessionKey}`;
      win.sessionStorage.setItem(clearanceKey, JSON.stringify({ rosterHandle: id }));

      const container = await renderSetup(win);
      await act(async () => button(container, "Preview students").click());
      await act(async () => checkboxByLabel(container, "I checked these students").click());

      vi.useFakeTimers();
      await act(async () => button(container, "Create clearance records").click());
      await act(async () => vi.advanceTimersByTime(15_001));

      expect(container.textContent).toContain("editing is locked");
      expect(button(container, "Check if the last create finished").disabled).toBe(false);
      expect(maybeButton(container, "Clear unfinished request")).toBeUndefined();

      // Pending status leaves Clear unfinished request hidden and mutations locked
      await act(async () => button(container, "Check if the last create finished").click());
      expect(container.textContent).toContain(
        "The last create is still unconfirmed. Do not repeat it.",
      );
      expect(maybeButton(container, "Clear unfinished request")).toBeUndefined();
      expect(container.textContent).toContain("editing is locked");

      // Unknown status reveals checkbox + disabled Clear unfinished request button
      await act(async () => button(container, "Check if the last create finished").click());
      expect(container.textContent).toContain(
        "The last create is still unconfirmed. Do not repeat it.",
      );
      const clearCheckbox = checkboxByLabel(
        container,
        "I checked the existing records and want to clear this unfinished request without repeating it",
      );
      expect(clearCheckbox.checked).toBe(false);
      expect(button(container, "Clear unfinished request").disabled).toBe(true);

      await act(async () => clearCheckbox.click());
      expect(button(container, "Clear unfinished request").disabled).toBe(false);

      await act(async () => button(container, "Clear unfinished request").click());
      expect(container.textContent).toContain(
        "Unfinished request cleared. Reload the saved setup before continuing.",
      );
      expect(container.textContent).not.toContain("editing is locked");
      expect(maybeButton(container, "Check if the last create finished")).toBeUndefined();
      expect(maybeButton(container, "Clear unfinished request")).toBeUndefined();
      expect(button(container, "Preview students").disabled).toBe(false);
      expect(JSON.parse(win.sessionStorage.getItem(clearanceKey)!)).toEqual({ rosterHandle: id });
      expect(initializeCalls).toBe(1);
    });
  },
);
