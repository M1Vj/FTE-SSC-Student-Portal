import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  evaluateClearance,
  type ClearanceEvidence,
  type ClearanceSignoff,
} from "../../src/domain/clearance";
import {
  projectConfigurationEnvelope,
  type ClearanceConfigurationDraft,
} from "../../src/domain/clearance-configuration";
import type { ClearanceCase } from "../../src/domain/clearance-workspace";
import { adminLogin, sandboxOrigin } from "./helpers/admin-login.mjs";

// Never retain sandbox setup links or credentials in test artifacts.
test.use({ trace: "off", screenshot: "off", video: "off" });

const CASE_1_ID = "00000000-0000-4000-8000-000000000001";
const CASE_2_ID = "00000000-0000-4000-8000-000000000002";

function expectPrivacyHeaders(headers: Record<string, string>) {
  expect(headers["cache-control"]).toBe("private, no-store");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
}

test("Layer 1: clearance routes fail closed unauthenticated, reject non-POST with privacy headers, and isolate env-admin vs officer access", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(150_000);

  for (const route of ["/admin/clearance", "/admin/clearance/setup"]) {
    await page.goto(route);
    await expect(page).not.toHaveURL(new RegExp(`${route.replaceAll("/", "\\/")}$`));
    await expect(page.locator(".admin-shell")).toHaveCount(0);
  }

  expect((await request.get(`/admin/clearance/print/${CASE_1_ID}`)).status()).toBe(404);

  for (const endpoint of [
    "/api/admin/clearance/setup",
    "/api/admin/clearance/desk",
    "/api/admin/clearance/print",
  ]) {
    const postRes = await request.post(endpoint, { data: { action: "bootstrap" } });
    expect(postRes.status(), `POST ${endpoint}`).toBe(503);
    expectPrivacyHeaders(postRes.headers());

    const getRes = await request.get(endpoint);
    expect(getRes.status(), `GET ${endpoint}`).toBe(405);
    expectPrivacyHeaders(getRes.headers());
  }

  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin");
  await expect(
    page.getByRole("navigation", { name: "Admin sections" }).getByRole("link", {
      name: "Clearance",
      exact: true,
    }),
  ).toHaveCount(0);

  await page.goto("/admin/clearance/setup/offices");
  await expect(page.getByRole("region", { name: "Clearance setup unavailable" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Build the clearance checklist");

  for (const route of ["/admin/clearance", "/admin/clearance/setup"]) {
    await page.goto(route);
    const main = page.locator("main");
    const status = main.locator('[role="status"]');
    await expect(status).toHaveCount(1);
    await expect(status).toContainText(
      "Clearance requires a hosted officer or primary administrator account.",
    );
    await expect(status.locator("button, form, a[href]")).toHaveCount(0);
    await expect(status).not.toContainText(/logout/i);

    for (const viewport of [
      { width: 320, height: 800 },
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      );
      expect(overflow, `${route} overflow at ${viewport.width}px`).toBe(true);
      const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(audit.violations, `${route} axe at ${viewport.width}px`).toEqual([]);
    }
  }

  async function createOfficerAndSignIn(grantClearance: boolean) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/settings?tab=accounts");
    const invitation = page.getByRole("region", { name: "Invite an officer account" });
    await invitation
      .getByRole("textbox", { name: "Officer email" })
      .fill(`clearance-${grantClearance ? "yes" : "no"}-${randomUUID()}@example.invalid`);
    if (grantClearance) {
      await invitation.getByRole("checkbox", { name: "Clearance", exact: true }).check();
    } else {
      await invitation.getByRole("checkbox", { name: "Event attendance", exact: true }).check();
    }
    await invitation.getByRole("checkbox", { name: /I confirm this invitation/ }).check();
    await invitation.getByRole("button", { name: "Create invitation", exact: true }).click();
    const setupField = page.getByRole("textbox", { name: "Setup link", exact: true });
    await expect(setupField).toBeVisible();
    const setupUrl = await setupField.inputValue();

    const officerContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      extraHTTPHeaders: { "x-fte-auth-enforce": "true" },
    });
    const officerPage = await officerContext.newPage();
    await officerPage.goto(setupUrl);
    const password = `Fixture-${randomUUID()}!`;
    await officerPage.getByLabel("New password", { exact: true }).fill(password);
    await officerPage.getByLabel("Confirm password", { exact: true }).fill(password);
    await officerPage.getByRole("button", { name: "Set password", exact: true }).click();
    await expect(officerPage).toHaveURL(`${sandboxOrigin}/admin`);
    return { officerContext, officerPage };
  }

  const denied = await createOfficerAndSignIn(false);
  try {
    await denied.officerPage.goto("/admin/clearance");
    await expect(
      denied.officerPage.getByRole("region", { name: "This admin page isn’t here" }),
    ).toBeVisible();
    await denied.officerPage.goto("/admin/clearance/setup");
    await expect(
      denied.officerPage.getByRole("region", { name: "Clearance setup unavailable" }),
    ).toBeVisible();
    await expect(denied.officerPage.locator("main")).not.toContainText(
      "Build the clearance checklist",
    );
  } finally {
    await denied.officerContext.close();
  }

  const granted = await createOfficerAndSignIn(true);
  try {
    expect((await granted.officerPage.goto("/admin/clearance"))?.status()).toBe(200);
    await expect(granted.officerPage.locator("main").getByRole("status")).toContainText(
      "Clearance setup is unavailable.",
    );
    await expect(
      granted.officerPage.getByRole("link", { name: "Go to Dashboard", exact: true }),
    ).toHaveAttribute("href", "/admin");
    await expect(
      granted.officerPage.getByRole("link", { name: "Open Settings", exact: true }),
    ).toHaveCount(0);
    await granted.officerPage.goto("/admin/clearance/setup");
    await expect(
      granted.officerPage.getByRole("region", { name: "Clearance setup unavailable" }),
    ).toBeVisible();
    await expect(granted.officerPage.locator("main")).not.toContainText(
      "Build the clearance checklist",
    );
  } finally {
    await granted.officerContext.close();
  }
});

test("Layer 2A: clearance setup harness walks steps 1-4, recovers lost approval, disables live checkbox, and clears unfinished init with zero records created", async ({
  page,
}) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });

  const sessionKey = "a".repeat(64);
  const termId = "term-clearance-e2e";
  const templateId = "template-clearance-e2e";
  const termLabel = "First Semester AY 2026-2027 (Clearance E2E)";
  const payableId = "11111111-1111-4111-8111-111111111111";
  const versions: Array<{
    revision: number;
    digest: string;
    draft: ReturnType<typeof projectConfigurationEnvelope>;
  }> = [];
  const approvals: Array<{ revision: number; digest: string }> = [];
  let active: { revision: number; digest: string } | null = null;
  let failNextApprove = true;
  let failNextInit = true;
  let committedInitCount = 0;

  await page.route("**/api/admin/clearance/setup", async (route) => {
    expect(route.request().headers()["referer"]).toBeUndefined();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const action = String(body?.action ?? "");
    const respond = (payload: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });

    if (action === "bootstrap" || action === "reload") {
      return respond({
        sessionKey,
        result: {
          termId,
          templateId,
          termLabel,
          rosterSummary: { revision: 1, verifiedStudentCount: 2 },
          sourceCatalog: {
            payments: [
              { id: payableId, label: "SSC Semestral Fee", version: 1, chargeCents: 15000 },
            ],
            attendance: [],
          },
          paymentPolicy: {
            mode: "all_payables",
            coverageComplete: true,
            approvalSupported: true,
            sourceCount: 1,
            blockerCount: 0,
            blockers: [],
            activeApprovalCurrent: true,
          },
          configuration: {
            versions: structuredClone(versions),
            approvals: structuredClone(approvals),
            active: active ? { ...active } : null,
            audit: [],
          },
        },
      });
    }

    if (action === "stage_configuration") {
      const draft = body.draft as ClearanceConfigurationDraft;
      const envelope = projectConfigurationEnvelope(draft);
      const revision = versions.length + 1;
      const digest = createHash("sha256")
        .update(JSON.stringify({ revision, envelope }))
        .digest("hex");
      const record = { revision, digest, draft: envelope };
      versions.push(record);
      return respond({ sessionKey, result: record });
    }

    if (action === "approve_configuration") {
      const revision = Number(body.revision);
      const digest = String(body.draftDigest);
      if (!approvals.some((a) => a.revision === revision && a.digest === digest)) {
        approvals.push({ revision, digest });
      }
      if (failNextApprove) {
        failNextApprove = false;
        return respond({ error: "Simulated lost approval reply." }, 503);
      }
      return respond({ sessionKey, result: { revision, digest } });
    }

    if (action === "publish_configuration") {
      active = { revision: Number(body.revision), digest: String(body.approvedDigest) };
      return respond({ sessionKey, result: active });
    }

    if (action === "plan_initialization") {
      const current = versions.at(-1)!;
      return respond({
        sessionKey,
        result: {
          termId,
          templateId,
          generation: 1,
          revision: active!.revision,
          digest: active!.digest,
          rosterRevision: 1,
          studentIds: ["23-1-90001", "23-1-90002"],
          template: current.draft.template,
        },
      });
    }

    if (action === "initialize") {
      if (failNextInit) {
        failNextInit = false;
        return respond({ error: "Simulated lost initialization reply." }, 503);
      }
      committedInitCount += 1;
      return respond({ sessionKey, result: { insertedCases: 2 } });
    }

    if (action === "recover_initialization") {
      return respond({
        sessionKey,
        result: { status: committedInitCount > 0 ? "committed" : "unknown" },
      });
    }

    return respond({ error: "Unsupported setup mock action." }, 400);
  });

  await page.goto("/admin/ui-kit?clearanceHarness=setup");
  const setup = page.locator('section[aria-label="Clearance setup"]');
  await expect(setup).toContainText("2 verified students are on the roster.");

  await setup.getByRole("button", { name: "Use all 1 listed term payables", exact: true }).click();
  await setup.getByRole("button", { name: "Save reviewed draft", exact: true }).click();

  await setup.getByLabel("I checked this exact checklist and the student roster").check();
  await setup.getByRole("button", { name: "Approve checklist", exact: true }).click();
  await expect(setup.getByRole("alert")).toContainText("This request could not be confirmed.");
  await setup.getByRole("button", { name: "Reload saved setup", exact: true }).click();

  const liveCheckbox = setup.getByLabel("Use approved version 1 for this term");
  const makeLiveButton = setup.getByRole("button", { name: "Make checklist live", exact: true });
  await expect(liveCheckbox).toBeEnabled();
  await liveCheckbox.check();
  await makeLiveButton.click();
  await expect(liveCheckbox).toBeDisabled();
  await expect(makeLiveButton).toBeDisabled();

  await setup.getByRole("button", { name: "Preview students", exact: true }).click();
  await setup
    .getByLabel("I checked these students and want to create their clearance records")
    .check();
  await setup.getByRole("button", { name: "Create clearance records", exact: true }).click();
  await expect(setup.getByRole("alert")).toContainText("This request could not be confirmed.");
  await setup
    .getByRole("button", { name: "Check if the last create finished", exact: true })
    .click();
  await setup
    .getByLabel(
      "I checked the existing records and want to clear this unfinished request without repeating it",
    )
    .check();
  await setup.getByRole("button", { name: "Clear unfinished request", exact: true }).click();
  expect(committedInitCount).toBe(0);

  await setup.getByRole("button", { name: "Reload saved setup", exact: true }).click();
  await setup.getByRole("button", { name: "Preview students", exact: true }).click();
  await setup
    .getByLabel("I checked these students and want to create their clearance records")
    .check();
  await setup.getByRole("button", { name: "Create clearance records", exact: true }).click();
  await expect(setup).toContainText("Clearance records are ready.");
  await expect(
    setup.getByRole("link", { name: "Open the signing desk", exact: true }),
  ).toHaveAttribute("href", "/admin/clearance?view=desk");
  expect(committedInitCount).toBe(1);
});

test("Layer 2B: clearance desk harness hides setup link for non-operator officer, separates namesakes, signs, revokes, and cancels pending without duplicate sign-offs", async ({
  page,
}) => {
  test.setTimeout(120_000);
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });

  const sessionKey = "b".repeat(64);
  const template = {
    id: "template-desk-e2e",
    revision: 1,
    termId: "term-desk-e2e",
    requirements: [
      { id: "req-fee", label: "SSC Semestral Fee", kind: "payment" as const, sourceId: "src-fee" },
    ],
    signoffRoles: ["FTE SSC"],
  };

  type MockCaseState = {
    id: string;
    revision: number;
    studentId: string;
    name: string;
    program: string;
    year: string;
    signoffs: ClearanceSignoff[];
    recordedSignoffs: Array<{ role: string; name: string; at: string }>;
    pendingRequestId: string | null;
  };

  const cases = new Map<string, MockCaseState>([
    [
      CASE_1_ID,
      {
        id: CASE_1_ID,
        revision: 1,
        studentId: "23-1-90001",
        name: "Ana Santos",
        program: "BSEd",
        year: "3",
        signoffs: [],
        recordedSignoffs: [],
        pendingRequestId: null,
      },
    ],
    [
      CASE_2_ID,
      {
        id: CASE_2_ID,
        revision: 1,
        studentId: "23-1-90002",
        name: "Ana Santos",
        program: "BEEd",
        year: "2",
        signoffs: [],
        recordedSignoffs: [],
        pendingRequestId: null,
      },
    ],
  ]);

  function projectCase(state: MockCaseState): ClearanceCase {
    const evidence: ClearanceEvidence[] = [
      {
        templateId: template.id,
        templateRevision: template.revision,
        termId: template.termId,
        studentId: state.studentId,
        requirementId: "req-fee",
        sourceId: "src-fee",
        revision: 1,
        kind: "payment",
        final: true,
        chargeCents: 15000,
        paidCents: 15000,
      },
    ];
    const evaluation = evaluateClearance(template, state.studentId, evidence, [], state.signoffs);
    return {
      id: state.id,
      revision: state.revision,
      studentId: state.studentId,
      name: state.name,
      program: state.program,
      year: state.year,
      evaluation,
      authorizedRole: "FTE SSC",
      authorizedRoles: ["FTE SSC"],
      recordedSignoffs: state.recordedSignoffs,
      canResolveRequests: true,
      canRevoke: true,
      revocableRoles: state.signoffs.map((s) => s.role),
    };
  }

  const initialCase1Token = projectCase(cases.get(CASE_1_ID)!).evaluation.evaluationToken;
  const initialCase2Token = projectCase(cases.get(CASE_2_ID)!).evaluation.evaluationToken;
  const signRequests: Array<{
    caseId: string;
    requestId: string;
    expectedRevision: number;
    evaluationToken: string;
    role: string;
  }> = [];
  const cancelRequests: Array<{ caseId: string; requestId: string }> = [];
  let committedSigns = 0;

  await page.route("**/api/admin/clearance/desk", async (route) => {
    expect(route.request().headers()["referer"]).toBeUndefined();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const action = String(body?.action ?? "");
    const respond = (payload: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });

    if (action === "bootstrap") {
      return respond({
        sessionKey,
        result: {
          sessionKey,
          afterCaseId: null,
          termLabel: "First Semester AY 2026-2027 (Desk E2E)",
          templateLabel: "Standard Clearance",
          unavailableCaseCount: 0,
          pageInfo: { pageSize: 25, hasMore: true, nextCursor: CASE_2_ID },
          initialCases: [projectCase(cases.get(CASE_1_ID)!), projectCase(cases.get(CASE_2_ID)!)],
        },
      });
    }

    if (action === "inspect") {
      const state = cases.get(String(body.caseId))!;
      return respond({
        sessionKey,
        result: {
          status: state.pendingRequestId ? "pending" : "clear",
          observedVersion: state.revision,
        },
      });
    }

    if (action === "refresh") {
      const state = cases.get(String(body.caseId))!;
      return respond({ sessionKey, result: projectCase(state) });
    }

    if (action === "sign") {
      const req = body.request as {
        caseId: string;
        expectedRevision: number;
        evaluationToken: string;
        role: string;
        requestId: string;
      };
      signRequests.push({
        caseId: req.caseId,
        requestId: req.requestId,
        expectedRevision: req.expectedRevision,
        evaluationToken: req.evaluationToken,
        role: req.role,
      });
      const state = cases.get(req.caseId)!;
      const expectedToken = projectCase(state).evaluation.evaluationToken;
      if (
        req.expectedRevision !== state.revision ||
        req.evaluationToken !== expectedToken ||
        req.role !== "FTE SSC"
      ) {
        return respond({ error: "Stale revision, token, or role." }, 409);
      }
      if (state.id === CASE_1_ID) {
        if (signRequests.filter((r) => r.caseId === CASE_1_ID).length > 1) {
          throw new Error("Unexpected duplicate sign request for case 1");
        }
        state.pendingRequestId = req.requestId;
        return respond({ error: "Simulated lost sign-off response." }, 503);
      }
      const previousRevision = state.revision;
      state.revision += 1;
      state.signoffs = [
        {
          templateId: template.id,
          templateRevision: template.revision,
          termId: template.termId,
          studentId: state.studentId,
          role: req.role,
          actor: "officer:fixture",
          signerName: "Officer Fixture",
          evaluationToken: req.evaluationToken,
        },
      ];
      state.recordedSignoffs = [
        { role: req.role, name: "Officer Fixture", at: "2026-12-29T09:00:00.000Z" },
      ];
      committedSigns += 1;
      return respond({
        sessionKey,
        result: {
          requestId: req.requestId,
          previousRevision,
          signedEvaluationToken: req.evaluationToken,
          signedRole: req.role,
          item: projectCase(state),
        },
      });
    }

    if (action === "revoke") {
      const req = body.request as {
        caseId: string;
        role: string;
        expectedVersion: number;
        expectedEvaluationToken: string;
        requestId: string;
      };
      const state = cases.get(req.caseId)!;
      const previousVersion = state.revision;
      state.revision += 1;
      state.signoffs = [];
      state.recordedSignoffs = [];
      return respond({
        sessionKey,
        result: {
          requestId: req.requestId,
          previousVersion,
          previousEvaluationToken: req.expectedEvaluationToken,
          revokedRole: req.role,
          item: projectCase(state),
        },
      });
    }

    if (action === "inspect_resolution") {
      const state = cases.get(String(body.caseId))!;
      if (state.pendingRequestId) {
        return respond({
          sessionKey,
          result: {
            caseId: state.id,
            status: "pending",
            requestId: state.pendingRequestId,
            expectedVersion: state.revision,
            observedVersion: state.revision,
            createdAt: "2026-12-29T09:10:00.000Z",
          },
        });
      }
      return respond({
        sessionKey,
        result: { caseId: state.id, status: "clear", observedVersion: state.revision },
      });
    }

    if (action === "cancel_pending") {
      const req = body.request as { caseId: string; requestId: string };
      cancelRequests.push({ caseId: req.caseId, requestId: req.requestId });
      const state = cases.get(req.caseId)!;
      state.pendingRequestId = null;
      return respond({
        sessionKey,
        result: {
          caseId: state.id,
          requestId: req.requestId,
          status: "cancelled",
          observedVersion: state.revision,
          reloadRequired: true,
          automaticRetryAllowed: false,
        },
      });
    }

    return respond({ error: "Unsupported desk mock action." }, 400);
  });

  await page.goto("/admin/ui-kit?clearanceHarness=desk");
  const desk = page.locator('section[aria-label="Clearance workspace"]');
  await expect(desk).toBeVisible();
  await expect(page.getByRole("link", { name: "Clearance setup", exact: true })).toHaveCount(0);
  await expect(page.locator('section[aria-label="Paged officer clearance"]')).toContainText(
    "More students are available on the next page.",
  );

  // Select the second namesake student (23-1-90002), sign off, refresh, and revoke cleanly.
  await desk.getByRole("button", { name: /23-1-90002/ }).click();
  await expect(desk.locator(".clearance-desk__student")).toContainText(
    "23-1-90002 · BEEd · Year 2",
  );
  const reviewCheckbox = desk.getByLabel("I checked this student's identity and requirements.");
  await expect(reviewCheckbox).toBeEnabled();
  await reviewCheckbox.check();
  await desk.getByRole("button", { name: "Sign off", exact: true }).click();
  await expect(desk).toContainText("Ana Santos: sign-off saved.");
  expect(committedSigns).toBe(1);

  await desk.getByRole("button", { name: "Refresh status", exact: true }).click();
  const revokeSection = desk.locator('section[aria-label="Revoke recorded signature"]');
  await expect(revokeSection).toBeVisible();
  await revokeSection.getByLabel("Recorded signature", { exact: true }).selectOption("FTE SSC");
  await revokeSection
    .getByLabel("Revocation reason", { exact: true })
    .fill("Signed wrong namesake");
  await revokeSection
    .getByLabel("I confirm revoking the selected signature for this student.")
    .check();
  await revokeSection.getByRole("button", { name: "Revoke signature", exact: true }).click();
  await expect(desk).toContainText("Signature revoked.");

  // Switch to the first namesake (23-1-90001), lose a sign-off reply, and cancel pending without duplicating signs.
  await desk.getByRole("button", { name: /23-1-90001/ }).click();
  await expect(desk.locator(".clearance-desk__student")).toContainText(
    "23-1-90001 · BSEd · Year 3",
  );
  await expect(reviewCheckbox).toBeEnabled();
  await reviewCheckbox.check();
  await desk.getByRole("button", { name: "Sign off", exact: true }).click();
  await expect(desk.getByRole("alert")).toContainText("Save could not be confirmed.");

  const resolveSection = desk.locator('section[aria-label="Resolve pending save"]');
  await resolveSection.getByRole("button", { name: "Inspect pending save", exact: true }).click();
  await resolveSection.getByLabel("Reason for cancellation").fill("Officer network dropped");
  await resolveSection
    .getByLabel(
      "I confirm cancellation prevents the original save from executing, does NOT issue a clearance, and does NOT retry it.",
    )
    .check();
  await resolveSection.getByRole("button", { name: "Cancel pending save", exact: true }).click();
  await expect(desk).toContainText("Pending save cancelled.");
  await desk.getByRole("button", { name: "Check original save", exact: true }).click();
  await expect(
    desk.getByLabel("I checked this student's identity and requirements."),
  ).toBeEnabled();
  expect(committedSigns).toBe(1);
  expect(signRequests).toEqual([
    expect.objectContaining({
      caseId: CASE_2_ID,
      expectedRevision: 1,
      evaluationToken: initialCase2Token,
      role: "FTE SSC",
    }),
    expect.objectContaining({
      caseId: CASE_1_ID,
      expectedRevision: 1,
      evaluationToken: initialCase1Token,
      role: "FTE SSC",
    }),
  ]);
  expect(cancelRequests).toEqual([{ caseId: CASE_1_ID, requestId: signRequests[1]!.requestId }]);
});

test("Layer 2C: clearance print harness renders draft slip, refreshes via /api/admin/clearance/print, and clears on session change", async ({
  page,
}) => {
  expect(await adminLogin(page, sandboxOrigin)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });

  let calls = 0;
  await page.route("**/api/admin/clearance/print", async (route) => {
    expect(route.request().headers()["referer"]).toBeUndefined();
    calls += 1;
    const sessionKey = calls >= 3 ? "d".repeat(64) : "c".repeat(64);
    const checkedAt = calls === 1 ? "2026-12-29T10:00:00.000Z" : "2026-12-29T10:05:00.000Z";
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        sessionKey,
        result: {
          caseId: CASE_1_ID,
          revision: calls + 1,
          termLabel: "First Semester AY 2026-2027",
          student: {
            name: "Ana Santos",
            id: "23-1-90001",
            programAndYear: "BSEd · Year 3",
            faculty: "Faculty of Teacher Education",
          },
          finances: {
            collectiblesCents: 15000,
            balanceCents: 0,
            finesCents: 0,
          },
          signoffRoles: ["FTE SSC"],
          review: {
            checkedAt,
            status: "cleared",
            requirements: [
              { id: "req-fee", label: "SSC Semestral Fee", status: "satisfied", stale: false },
            ],
            signoffs: [
              {
                role: "FTE SSC",
                status: "current",
                name: "Officer Fixture",
                at: "2026-12-29T09:30:00.000Z",
              },
            ],
          },
        },
      }),
    });
  });

  await page.goto(`/admin/ui-kit?clearanceHarness=print&caseId=${CASE_1_ID}`);
  const slip = page.locator('article[aria-label="Draft internal clearance slip"]');
  await expect(slip).toBeVisible();
  await expect(slip).toContainText("DRAFT — NOT AN ISSUED CLEARANCE");
  await expect(slip).toContainText("Ana Santos");
  await expect(slip).toContainText("23-1-90001");
  await expect(slip).toContainText("All sign-offs complete");
  await expect(slip).toContainText("Cleared by Officer Fixture");
  await expect(page.locator('time[datetime="2026-12-29T10:00:00.000Z"]')).toBeVisible();

  await page.getByRole("button", { name: "Refresh preview", exact: true }).click();
  await expect(page.locator('time[datetime="2026-12-29T10:05:00.000Z"]')).toBeVisible();

  await page.getByRole("button", { name: "Refresh preview", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Your session changed.");
  await expect(slip).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Refresh preview", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Refresh and print", exact: true })).toBeDisabled();
});
