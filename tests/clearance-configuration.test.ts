import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ClearanceConfiguration } from "../src/components/admin/clearance/clearance-configuration";
import {
  newClearanceConfiguration,
  configurationErrors,
  reviewConfiguration,
} from "../src/domain/clearance-configuration";
const valid = () => ({
  ...newClearanceConfiguration(),
  term: "Synthetic term",
  applicableGroups: ["Synthetic group"],
  signoffRoles: ["Synthetic council office"],
  requirements: [
    {
      label: "Synthetic evidence",
      kind: "manual" as const,
      manualVerification: true,
      verificationGuidance: "Synthetic reference",
    },
  ],
});
describe("clearance configuration planning", () => {
  it("starts without invented term, requirements or group enrollment", () => {
    const d = newClearanceConfiguration();
    expect(d.term).toBe("");
    expect(d.requirements).toEqual([]);
    expect(d.applicableGroups).toEqual([]);
    expect(d.signoffRoles).toEqual(["FTE SSC"]);
    expect(configurationErrors(d)).toHaveLength(3);
  });
  it("reviews isolated draft snapshots without publishing", () => {
    const d = valid();
    const result = reviewConfiguration(d);
    d.signoffRoles[0] = "changed";
    expect(result.status).toBe("draft-only");
    expect(result.configuration.signoffRoles[0]).toBe("Synthetic council office");
  });
  it.each(["", " ", "a\u200bb", "a\nb", "x".repeat(201)])("rejects invalid term %s", (term) =>
    expect(configurationErrors({ ...valid(), term }).length).toBeGreaterThan(0),
  );
  it("rejects duplicate groups and roles after whitespace/case normalization", () => {
    expect(configurationErrors({ ...valid(), applicableGroups: ["A", " a "] })).toContain(
      "Applicable groups must not contain duplicates.",
    );
    expect(configurationErrors({ ...valid(), signoffRoles: ["Dean", " dean "] })).toContain(
      "Signoff roles must not contain duplicates.",
    );
  });
  it("requires explicit evidence guidance for manual verification", () => {
    const d = valid();
    d.requirements[0].verificationGuidance = "";
    expect(() => reviewConfiguration(d)).toThrow("approved evidence");
  });
  it("does not require manual guidance for source-only payment", () => {
    const d = {
      ...valid(),
      requirements: [
        {
          label: "Synthetic payment",
          kind: "payment" as const,
          manualVerification: false,
          verificationGuidance: "",
        },
      ],
    };
    expect(configurationErrors(d)).toEqual([]);
  });
  it("rejects blank and duplicate requirements", () => {
    const d = valid();
    d.requirements.push({ ...d.requirements[0] });
    expect(configurationErrors(d)).toContain("Requirement names must be unique.");
    d.requirements[0].label = "";
    expect(configurationErrors(d).length).toBeGreaterThan(0);
  });
  it("renders explicit inactive publication and draft loss boundaries", () => {
    const html = renderToStaticMarkup(createElement(ClearanceConfiguration));
    expect(html).toContain("Publish template (unavailable)");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-describedby/);
    expect(html).toContain("lost when you leave or reload");
    expect(html).toContain("Missing records remain unknown");
    expect(html).toContain("Publishing is available only from the connected Clearance setup page.");
  });
});
