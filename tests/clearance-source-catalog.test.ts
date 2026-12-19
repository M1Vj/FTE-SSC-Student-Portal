import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { operatorHttpResponse, type OperatorServices } from "../src/server/clearance/operator-http";
import { projectConfigurationEnvelope } from "../src/domain/clearance-configuration";
import {
  reviewOperatorConfiguration,
  type OperatorContext,
  WHOLE_TERM_ROSTER_GROUP,
} from "../src/server/clearance/operator-context";
const id = "00000000-0000-4000-8000-000000000081";
const catalog = {
  payments: [{ id, label: "Synthetic dues", version: 2, chargeCents: 12500 }],
  attendance: [],
};
const scope = { termId: "term", termLabel: "Term", templateId: "draft" };
const session = {
  subject: "officer:00000000-0000-4000-8000-000000000071",
  officerEpoch: 1,
  sessionScope: "a".repeat(64),
};
async function bootstrap(sources: unknown) {
  return operatorHttpResponse(
    new Request("https://synthetic.example.test/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "bootstrap" }),
    }),
    scope,
    {
      guard: async () => {},
      readSession: async () => session,
      open: async () =>
        ({
          sourceCatalog: async () => sources,
          configuration: {
            read: async () => ({ versions: [], approvals: [], active: null, audit: [] }),
          },
        }) as unknown as OperatorServices,
    },
  );
}
it("projects only the bounded authorized term source catalog into bootstrap", async () => {
  const response = await bootstrap(catalog);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.result.sourceCatalog).toEqual(catalog);
  expect(Object.keys(body.result).sort()).toEqual([
    "configuration",
    "sourceCatalog",
    "templateId",
    "termId",
    "termLabel",
  ]);
});
it.each([
  undefined,
  null,
  { ...catalog, roster: [{ name: "Synthetic private name" }] },
  { ...catalog, payments: [{ ...catalog.payments[0], secret: "synthetic-forbidden-field" }] },
])("does not expose missing or overbroad catalog responses %j", async (sources) => {
  const response = await bootstrap(sources);
  expect(response.status).toBe(503);
  expect(await response.text()).not.toMatch(/Synthetic private name|synthetic-forbidden-field/);
});
it("fresh server review rejects foreign, missing and stale-charge sources, while manual policy remains separate", () => {
  const context: OperatorContext = {
    actor: session.subject,
    term: { id: "term", label: "Term" },
    templateId: "draft",
    grants: [],
    proof: "d".repeat(64),
    roster: {
      revision: 1,
      identities: [{ studentId: "S-1", name: "Synthetic One" }],
      memberships: [{ termId: "term", studentId: "S-1" }],
    },
    sources: catalog,
  };
  const draft = {
    templateId: "draft",
    termId: "term",
    revision: 1,
    term: "Term",
    applicableGroups: [WHOLE_TERM_ROSTER_GROUP],
    signoffRoles: ["finance"],
    requirements: [
      {
        id: "dues",
        sourceId: id,
        label: "Reviewed dues",
        kind: "payment" as const,
        chargeCents: "12500",
        manualVerification: true,
        verificationGuidance: "Inspect authorized evidence",
      },
    ],
  };
  const envelope = projectConfigurationEnvelope(draft);
  expect(
    reviewOperatorConfiguration(envelope, context, session.subject).reviewedStudentIds,
  ).toEqual(["S-1"]);
  expect(() =>
    reviewOperatorConfiguration(
      envelope,
      { ...context, sources: { payments: [], attendance: [] } },
      session.subject,
    ),
  ).toThrow();
  expect(() =>
    reviewOperatorConfiguration(
      envelope,
      {
        ...context,
        sources: {
          ...catalog,
          payments: [{ ...catalog.payments[0], chargeCents: 15000, version: 3 }],
        },
      },
      session.subject,
    ),
  ).toThrow();
  const foreign = structuredClone(envelope);
  foreign.template.requirements[0].sourceId = "other-term-source";
  expect(() => reviewOperatorConfiguration(foreign, context, session.subject)).toThrow();
  const manual = projectConfigurationEnvelope({
    ...draft,
    requirements: [
      { ...draft.requirements[0], kind: "manual", sourceId: "paper", chargeCents: undefined },
    ],
  });
  expect(
    reviewOperatorConfiguration(
      manual,
      { ...context, sources: { payments: [], attendance: [] } },
      session.subject,
    ).reviewedStudentIds,
  ).toEqual(["S-1"]);
});
