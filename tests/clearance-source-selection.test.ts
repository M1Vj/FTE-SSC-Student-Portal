import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { ClearanceConfiguration } from "../src/components/admin/clearance/clearance-configuration";
import type { ClearanceConfigurationDraft } from "../src/domain/clearance-configuration";
import type { ClearancePaymentPolicy } from "../src/domain/clearance-payment-policy";
import { projectConfigurationEnvelope } from "../src/domain/clearance-configuration";
import { ClearanceOperatorSetup } from "../src/components/admin/clearance/operator-setup";
import { operatorHttpResponse } from "../src/server/clearance/operator-http";
import {
  createConfigurationWorkflow,
  type ConfigurationState,
} from "../src/server/clearance/configuration-store";
vi.mock("server-only", () => ({}));

const jsdomModule = process.env.CLEARANCE_JSDOM_MODULE;
let dom: { window: Window & typeof globalThis } | undefined;
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  dom = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const payable = "00000000-0000-4000-8000-000000000081";
const event = "00000000-0000-4000-8000-000000000082";
const catalog = {
  payments: [{ id: payable, label: "Synthetic council dues", version: 2, chargeCents: 12500 }],
  attendance: [{ id: event, label: "Synthetic assembly", revision: 3 }],
};
const draft = (
  kind: "payment" | "attendance" | "manual" = "payment",
): ClearanceConfigurationDraft => ({
  templateId: "draft",
  termId: "term",
  revision: 1,
  term: "Term",
  applicableGroups: ["All verified students imported for this term"],
  requirements: [
    {
      id: "requirement",
      label: "Reviewed requirement",
      kind,
      sourceId: kind === "manual" ? "paper" : "",
      manualVerification: true,
      verificationGuidance: "Inspect the authorized source",
    },
  ],
  signoffRoles: ["finance"],
});
async function mount(initial = draft(), sources: typeof catalog = catalog) {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://synthetic.example.test",
  });
  vi.stubGlobal("window", dom!.window);
  vi.stubGlobal("document", dom!.window.document);
  vi.stubGlobal("navigator", dom!.window.navigator);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("sessionStorage", dom!.window.sessionStorage);
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const save = vi.fn(async (value: ClearanceConfigurationDraft) => {
    void value;
  });
  await act(async () =>
    root!.render(
      createElement<NonNullable<Parameters<typeof ClearanceConfiguration>[0]>>(
        ClearanceConfiguration,
        { initialDraft: initial, sourceCatalog: sources, onSaveDraft: save },
      ),
    ),
  );
  return { container, save };
}
function select(container: Element, label: string) {
  const field = [...container.querySelectorAll("label")].find((node) =>
    node.textContent?.startsWith(label),
  );
  const node = field?.querySelector("select");
  expect(node).toBeDefined();
  expect(node).not.toBeNull();
  return node!;
}
async function choose(node: HTMLSelectElement, value: string) {
  await act(async () => {
    node.value = value;
    node.dispatchEvent(new dom!.window.Event("change", { bubbles: true }));
  });
}
async function saveDraft(container: Element) {
  const node = [...container.querySelectorAll("button")].find(
    (node) => node.textContent === "Save reviewed draft",
  )!;
  await act(async () => node.click());
}
describe.skipIf(!jsdomModule)("mounted source selection", () => {
  it("requires an explicit labeled payment selection and saves the exact source and catalog charge", async () => {
    const { container, save } = await mount();
    const payment = select(container, "Payment source");
    expect(payment.value).toBe("");
    expect(payment.textContent).toContain("Synthetic council dues");
    await choose(payment, payable);
    await saveDraft(container);
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        requirements: [
          expect.objectContaining({ sourceId: payable, chargeCents: "12500", kind: "payment" }),
        ],
      }),
    );
  });
  it("builds every listed payable only after the bulk action, preserving deliberate office configuration", async () => {
    const sources = {
      ...catalog,
      payments: [
        ...catalog.payments,
        {
          id: "00000000-0000-4000-8000-000000000083",
          label: "Synthetic second payable",
          version: 1,
          chargeCents: 5000,
        },
      ],
    };
    const { container, save } = await mount(draft("manual"), sources);
    expect(save).not.toHaveBeenCalled();
    const bulk = [...container.querySelectorAll("button")].find((node) =>
      node.textContent?.includes("Use all 2 listed term payables"),
    )!;
    await act(async () => bulk.click());
    await saveDraft(container);
    const value = save.mock.calls[0][0];
    expect(
      value.requirements.map((r) => ({
        kind: r.kind,
        sourceId: r.sourceId,
        chargeCents: r.chargeCents,
        manualVerification: r.manualVerification,
      })),
    ).toEqual(
      sources.payments.map((source) => ({
        kind: "payment",
        sourceId: source.id,
        chargeCents: String(source.chargeCents),
        manualVerification: false,
      })),
    );
    expect(value.signoffRoles).toEqual(["finance"]);
    expect(container.textContent).toContain("Showing payables linked to this term");
  });
  it("shows all-payables coverage blockers and prevents off-system substitutions", async () => {
    const { container, save } = await mount();
    const policy: ClearancePaymentPolicy = {
      mode: "all_payables",
      revision: 1,
      coverageComplete: false,
      approvalSupported: false,
      sourceCount: 1,
      blockerCount: 1,
      blockers: [{ payableId: payable, reason: "unclassified" }],
      sourceDigest: null,
    };
    await act(async () =>
      root!.render(
        createElement<NonNullable<Parameters<typeof ClearanceConfiguration>[0]>>(
          ClearanceConfiguration,
          {
            key: "policy",
            initialDraft: draft(),
            sourceCatalog: catalog,
            paymentPolicy: policy,
            onSaveDraft: save,
          },
        ),
      ),
    );
    expect(container.textContent).toContain("All applicable payables must be paid");
    expect(container.textContent).toContain("unclassified");
    expect(select(container, "Evidence type").disabled).toBe(true);
    const bulk = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Use all"),
    )!;
    expect(bulk.disabled).toBe(true);
    await saveDraft(container);
    expect(save).not.toHaveBeenCalled();
  });
  it("preserves a saved unavailable source and blocks saving until reviewed replacement", async () => {
    const value = draft();
    value.requirements[0].sourceId = "retired-source";
    value.requirements[0].chargeCents = "12500";
    const { container, save } = await mount(value);
    expect(select(container, "Payment source").value).toBe("retired-source");
    expect(container.textContent).toContain("Unavailable saved source");
    await saveDraft(container);
    expect(save).not.toHaveBeenCalled();
  });
  it("clears a mapping only when its evidence type is deliberately changed", async () => {
    const { container, save } = await mount();
    await choose(select(container, "Payment source"), payable);
    await choose(select(container, "Evidence type"), "attendance");
    expect(select(container, "Attendance source").value).toBe("");
    await choose(select(container, "Attendance source"), event);
    await saveDraft(container);
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        requirements: [
          expect.objectContaining({ sourceId: event, chargeCents: undefined, kind: "attendance" }),
        ],
      }),
    );
  });
  it("blocks a stale saved charge without silently replacing it", async () => {
    const value = draft();
    value.requirements[0].sourceId = payable;
    value.requirements[0].chargeCents = "10000";
    const { container, save } = await mount(value);
    expect(container.textContent).toContain("catalog charge changed");
    expect(container.querySelector<HTMLInputElement>("input[readonly]")?.value).toBe("10000");
    await saveDraft(container);
    expect(save).not.toHaveBeenCalled();
    await choose(select(container, "Payment source"), payable);
    await saveDraft(container);
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("does not substitute a source when the term catalog is empty, while manual drafts still save", async () => {
    const { container, save } = await mount(draft(), { payments: [], attendance: [] });
    expect(select(container, "Payment source").value).toBe("");
    expect(container.textContent).toContain("No payment sources are mapped to this term");
    await saveDraft(container);
    expect(save).not.toHaveBeenCalled();
    await act(async () =>
      root!.render(
        createElement<NonNullable<Parameters<typeof ClearanceConfiguration>[0]>>(
          ClearanceConfiguration,
          {
            key: "manual",
            initialDraft: draft("manual"),
            sourceCatalog: { payments: [], attendance: [] },
            onSaveDraft: save,
          },
        ),
      ),
    );
    expect(container.querySelector("label select")?.textContent).not.toContain("Choose a source");
    await saveDraft(container);
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        requirements: [expect.objectContaining({ kind: "manual", sourceId: "paper" })],
      }),
    );
  });
  it("loads the trusted API catalog and submits a deliberate replacement from the actual setup editor", async () => {
    const value = draft();
    value.requirements[0].sourceId = "retired-source";
    value.requirements[0].chargeCents = "10000";
    const envelope = projectConfigurationEnvelope(value);
    let state: ConfigurationState = {
      versions: [
        {
          revision: 1,
          actor: "officer:00000000-0000-4000-8000-000000000071",
          digest: "b".repeat(64),
          draft: envelope,
        },
      ],
      approvals: [],
      active: null,
      audit: [],
    };
    const session = {
      subject: state.versions[0].actor,
      officerEpoch: 1,
      sessionScope: "a".repeat(64),
    };
    const scope = { termId: "term", termLabel: "Term", templateId: "draft" };
    const workflow = createConfigurationWorkflow({
      repository: {
        transaction: async (_key, work) => {
          const next = structuredClone(state);
          const result = await work(next);
          state = next;
          return result;
        },
      },
      session: async () => session,
      grants: async () =>
        ["read", "configure"].map((action) => ({
          subject: session.subject,
          termId: "term",
          action,
          role: null,
          active: true,
        })),
      review: async () => {
        throw Error("Policy approval is outside this UI selection test");
      },
    });
    const send = vi.fn<typeof fetch>(async (input, init) =>
      operatorHttpResponse(new Request(`https://synthetic.example.test${input}`, init), scope, {
        guard: async () => {},
        readSession: async () => session,
        open: async () =>
          ({ sourceCatalog: async () => catalog, configuration: workflow }) as never,
      }),
    );
    const { container } = await mount();
    vi.stubGlobal("fetch", send);
    await act(async () => root!.render(createElement(ClearanceOperatorSetup)));
    expect(select(container, "Payment source").value).toBe("retired-source");
    await choose(select(container, "Payment source"), payable);
    await saveDraft(container);
    const submitted = send.mock.calls
      .map(([, init]) => JSON.parse(init!.body as string))
      .find((body) => body.action === "stage_configuration");
    expect(submitted.draft.requirements[0]).toMatchObject({
      sourceId: payable,
      chargeCents: "12500",
    });
    expect(state.versions.at(-1)?.draft.template.sourcePlan?.bindings).toEqual([
      { requirementId: "requirement", sourceId: payable, kind: "payment", chargeCents: 12500 },
    ]);
    expect(state.approvals).toEqual([]);
    expect(state.active).toBeNull();
  });
});
