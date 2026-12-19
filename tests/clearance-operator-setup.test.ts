import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";

vi.mock("server-only", () => ({}));

import { ClearanceOperatorSetup } from "../src/components/admin/clearance/operator-setup";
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

const sessionKey = "a".repeat(64);
const digest1 = "b".repeat(64);
const digest2 = "c".repeat(64);
const actor = "primary:00000000-0000-4000-8000-000000000071";

const payload = (result: unknown) =>
  new Response(JSON.stringify({ sessionKey, result }), {
    headers: { "Content-Type": "application/json" },
  });

const makeEnvelope = (termLabel = "Synthetic term") =>
  projectConfigurationEnvelope({
    templateId: "template",
    termId: "term",
    revision: 1,
    term: termLabel,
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

function inputByLabel(container: HTMLElement, labelText: string) {
  const label = [...container.querySelectorAll("label")].find((el) =>
    el.textContent?.includes(labelText),
  );
  expect(label, `Expected input label containing "${labelText}"`).toBeDefined();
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

describe.skipIf(!jsdomModule)("ClearanceOperatorSetup JSDOM regressions", () => {
  it("clears stale plan and confirmInit on Clear unfinished request and committed recovery until Preview students runs again", async () => {
    let recoverStatus: "unknown" | "committed" = "unknown";
    const envelope = makeEnvelope();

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
            versions: [{ revision: 1, digest: digest1, actor, draft: envelope }],
            approvals: [{ revision: 1, digest: digest1, actor }],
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
        return new Promise<Response>(() => {});
      }
      if (action === "recover_initialization") {
        return payload({ status: recoverStatus });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await setupDom(send);
    const container = await renderSetup(win);

    // 1. Plan & confirm, time out initialize, recover "unknown", then Clear unfinished request
    await act(async () => button(container, "Preview students").click());
    await act(async () => inputByLabel(container, "I checked these students").click());
    expect(button(container, "Create clearance records").disabled).toBe(false);

    vi.useFakeTimers();
    await act(async () => button(container, "Create clearance records").click());
    await act(async () => vi.advanceTimersByTime(15_001));

    await act(async () => button(container, "Check if the last create finished").click());
    await act(async () =>
      inputByLabel(
        container,
        "I checked the existing records and want to clear this unfinished request without repeating it",
      ).click(),
    );
    await act(async () => button(container, "Clear unfinished request").click());

    expect(maybeButton(container, "Create clearance records")).toBeUndefined();
    expect(container.textContent).not.toContain("Show student IDs");
    expect(button(container, "Preview students").disabled).toBe(false);

    // Reviewing initialization plan again starts with confirmInit unchecked and Initialize disabled
    await act(async () => button(container, "Preview students").click());
    expect(inputByLabel(container, "I checked these students").checked).toBe(false);
    expect(button(container, "Create clearance records").disabled).toBe(true);

    // 2. Recovering status === "committed" also clears confirmInit
    await act(async () => inputByLabel(container, "I checked these students").click());
    expect(button(container, "Create clearance records").disabled).toBe(false);
    await act(async () => button(container, "Create clearance records").click());
    await act(async () => vi.advanceTimersByTime(15_001));

    recoverStatus = "committed";
    await act(async () => button(container, "Check if the last create finished").click());
    vi.useRealTimers();

    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "The last create finished. Clearance records are ready.",
    );
    expect(
      container.querySelector(
        '#clearance-step-records .clearance-setup-callout[data-tone="success"]',
      )?.textContent,
    ).toContain("Clearance records are ready.");
    expect(inputByLabel(container, "I checked these students").checked).toBe(false);
    expect(button(container, "Create clearance records").disabled).toBe(true);
  });

  it("disables Approve checklist and Make checklist live and their checkboxes while dirty === true until saved or discarded/reloaded", async () => {
    const v1 = { revision: 1, digest: digest1, actor, draft: makeEnvelope("Synthetic term v1") };
    const versions = [v1];
    const approvals: Array<{ revision: number; digest: string; actor: string }> = [];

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
            versions: [...versions],
            approvals: [...approvals],
            active: null,
            audit: [],
          },
        });
      }
      if (action === "stage_configuration") {
        const nextRev = versions.length + 1;
        const nextDigest = nextRev === 2 ? digest2 : "d".repeat(64);
        const nextEntry = {
          revision: nextRev,
          digest: nextDigest,
          actor,
          draft: makeEnvelope(`Synthetic term v${nextRev}`),
        };
        versions.push(nextEntry);
        return payload(nextEntry);
      }
      if (action === "approve_configuration") {
        const rev = Number(body.revision);
        const entry = versions.find((v) => v.revision === rev)!;
        approvals.push({ revision: entry.revision, digest: entry.digest, actor });
        return payload({ revision: entry.revision, digest: entry.digest, actor });
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await setupDom(send);
    const container = await renderSetup(win);

    // Phase A: unapproved latest draft -> Approve checklist + checkbox disabled while dirty === true
    const approveCheckbox = () =>
      inputByLabel(container, "I checked this exact checklist and the student roster");
    await act(async () => approveCheckbox().click());
    expect(button(container, "Approve checklist").disabled).toBe(false);

    await setInputValue(inputByLabel(container, "Approved term"), "Synthetic term dirty 1");
    expect(approveCheckbox().disabled).toBe(true);
    expect(button(container, "Approve checklist").disabled).toBe(true);

    // Discard + reload clears dirty and re-enables Approve checkbox
    await act(async () =>
      inputByLabel(container, "Discard my unsaved checklist changes when reloading").click(),
    );
    await act(async () => button(container, "Reload saved setup").click());
    expect(approveCheckbox().disabled).toBe(false);
    await act(async () => approveCheckbox().click());
    expect(button(container, "Approve checklist").disabled).toBe(false);

    // Dirty again, then Save reviewed draft clears dirty and keeps Approve checkbox enabled on new unapproved revision 2
    await setInputValue(inputByLabel(container, "Approved term"), "Synthetic term dirty 2");
    expect(approveCheckbox().disabled).toBe(true);
    expect(button(container, "Approve checklist").disabled).toBe(true);

    await act(async () => button(container, "Save reviewed draft").click());
    expect(approveCheckbox().disabled).toBe(false);

    // Phase B: approved revision 2 -> Make checklist live + checkbox disabled while dirty === true
    await act(async () => approveCheckbox().click());
    await act(async () => button(container, "Approve checklist").click());

    const selectCheckbox = () => inputByLabel(container, "Use approved version 2 for this term");
    await act(async () => selectCheckbox().click());
    expect(button(container, "Make checklist live").disabled).toBe(false);

    await setInputValue(inputByLabel(container, "Approved term"), "Synthetic term dirty 3");
    expect(selectCheckbox().disabled).toBe(true);
    expect(button(container, "Make checklist live").disabled).toBe(true);

    await act(async () =>
      inputByLabel(container, "Discard my unsaved checklist changes when reloading").click(),
    );
    await act(async () => button(container, "Reload saved setup").click());
    expect(selectCheckbox().disabled).toBe(false);
    await act(async () => selectCheckbox().click());
    expect(button(container, "Make checklist live").disabled).toBe(false);
  });

  it("focuses <h2 tabindex='-1'>Step 2 Build the clearance checklist</h2> on successful Save reviewed draft and renders a single role='alert' banner on failure", async () => {
    const v1 = { revision: 1, digest: digest1, actor, draft: makeEnvelope("Synthetic term v1") };
    const versions = [v1];
    let failNextStage = false;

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
            versions: [...versions],
            approvals: [],
            active: null,
            audit: [],
          },
        });
      }
      if (action === "stage_configuration") {
        if (failNextStage) {
          failNextStage = false;
          return new Response(JSON.stringify({ error: "Setup unavailable" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
        const entry = {
          revision: 2,
          digest: digest2,
          actor,
          draft: makeEnvelope("Synthetic term saved"),
        };
        versions.push(entry);
        return payload(entry);
      }
      throw Error(`Unexpected action: ${action}`);
    });

    const win = await setupDom(send);
    const container = await renderSetup(win);

    // 1. Successful Save reviewed draft focuses <h2 tabindex="-1">Step 2 Build the clearance checklist</h2>
    await setInputValue(inputByLabel(container, "Approved term"), "Synthetic term saved");
    const saveButton = button(container, "Save reviewed draft");
    await act(async () => saveButton.focus());
    expect(win.document.activeElement).toBe(saveButton);

    await act(async () => saveButton.click());
    expect(container.textContent).toContain("Latest checklist version2");
    expect(container.textContent).toContain("Version 2 saved");

    const draftHeading = [...container.querySelectorAll("h2")].find(
      (h) => h.textContent?.trim() === "Step 2 Build the clearance checklist",
    );
    expect(draftHeading).toBeDefined();
    expect(draftHeading!.getAttribute("tabindex")).toBe("-1");
    expect(win.document.activeElement).toBe(draftHeading);

    // 2. Failed Save reviewed draft renders only a single role="alert" banner (no duplicate projectionError)
    failNextStage = true;
    await setInputValue(inputByLabel(container, "Approved term"), "Synthetic term failed save");
    await act(async () => button(container, "Save reviewed draft").click());

    const alerts = [...container.querySelectorAll('[role="alert"]')];
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textContent).toContain("This request could not be confirmed.");
    expect(container.textContent).not.toContain("Draft save could not be confirmed.");
  });
});
