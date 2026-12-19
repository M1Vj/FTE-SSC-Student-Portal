import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  SetupProgress,
  setupSteps,
  type SetupProgressInput,
} from "../src/components/admin/clearance/setup-progress";

const emptySetup: SetupProgressInput = {
  verifiedStudents: null,
  latestRevision: null,
  approvedRevision: null,
  liveRevision: null,
  liveIsLatestApproved: false,
  recordsCreated: false,
};

const liveSetup: SetupProgressInput = {
  ...emptySetup,
  verifiedStudents: 1,
  latestRevision: 3,
  approvedRevision: 3,
  liveRevision: 3,
  liveIsLatestApproved: true,
};

describe("guided clearance setup progress", () => {
  it("makes the roster the only next step when no verified students exist", () => {
    for (const verifiedStudents of [null, 0]) {
      const steps = setupSteps({ ...emptySetup, verifiedStudents });
      expect(steps.map(({ id, state }) => [id, state])).toEqual([
        ["roster", "next"],
        ["checklist", "later"],
        ["approve", "later"],
        ["records", "later"],
      ]);
      expect(steps[0].detail).toBe("No verified students yet");
    }
  });

  it("makes the checklist next after the roster and uses singular for one verified student", () => {
    const steps = setupSteps({ ...emptySetup, verifiedStudents: 1 });
    expect(steps[0]).toMatchObject({
      id: "roster",
      state: "done",
      detail: "1 verified student this term",
    });
    expect(steps[1]).toMatchObject({ id: "checklist", state: "next" });
  });

  it.each([
    [null, null, "Waiting for approval"],
    [3, null, "Version 3 approved, not live yet"],
    [null, 2, "Version 2 is live; newer version waits for approval"],
  ])(
    "keeps approval next with approved version %s and live version %s",
    (approvedRevision, liveRevision, detail) => {
      const steps = setupSteps({
        ...emptySetup,
        verifiedStudents: 1,
        latestRevision: 3,
        approvedRevision,
        liveRevision,
      });
      expect(steps[1]).toMatchObject({ id: "checklist", state: "done", detail: "Version 3 saved" });
      expect(steps[2]).toMatchObject({ id: "approve", state: "next", detail });
      expect(steps[3]).toMatchObject({
        id: "records",
        state: liveRevision === null ? "later" : "ready",
      });
    },
  );

  it("makes records ready, never claimed done, when the latest checklist is live", () => {
    const steps = setupSteps(liveSetup);
    expect(steps[2]).toMatchObject({
      id: "approve",
      state: "done",
      detail: "Version 3 is live",
    });
    expect(steps[3]).toMatchObject({
      id: "records",
      state: "ready",
      detail: "Creates missing records; existing records are kept",
    });
    const html = renderToStaticMarkup(createElement(SetupProgress, { steps }));
    expect(html).toContain("3 of 4 setup steps done");
    expect(html).not.toContain("Setup is complete");
  });

  it("marks records done and completes setup after the records are created", () => {
    const steps = setupSteps({ ...liveSetup, recordsCreated: true });
    expect(steps.map(({ state }) => state)).toEqual(["done", "done", "done", "done"]);
    const html = renderToStaticMarkup(createElement(SetupProgress, { steps }));
    expect(html).toContain("Setup is complete.");
    expect(html).not.toContain('aria-current="step"');
  });

  it("renders all four section links and marks only the next step as current", () => {
    const steps = setupSteps({ ...emptySetup, verifiedStudents: 4, latestRevision: 2 });
    const html = renderToStaticMarkup(createElement(SetupProgress, { steps }));
    expect(html).toContain('aria-label="Setup progress"');
    expect(html).toContain("2 of 4 setup steps done");
    expect(html.match(/href="#clearance-step-[a-z]+"/g)).toEqual([
      'href="#clearance-step-roster"',
      'href="#clearance-step-checklist"',
      'href="#clearance-step-approve"',
      'href="#clearance-step-records"',
    ]);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toMatch(
      /<li[^>]*data-state="next"[^>]*aria-current="step"[^>]*><a href="#clearance-step-approve"/,
    );
  });
});
