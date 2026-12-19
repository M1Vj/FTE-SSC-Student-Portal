import { describe, expect, it } from "vitest";
import { resolveStatus } from "../src/components/admin/ui/status-registry";

describe("admin status registry", () => {
  it("keeps event and expense drafts neutral and distinct from ongoing work", () => {
    expect(resolveStatus("event", "draft")).toEqual({ label: "Draft", tone: "neutral" });
    expect(resolveStatus("expense", "draft")).toEqual({ label: "Draft", tone: "neutral" });
    expect(resolveStatus("project-workflow", "ongoing")).toEqual({
      label: "Ongoing",
      tone: "info",
    });
  });

  it("keeps published event and expense statuses consistent", () => {
    expect(resolveStatus("event", "published")).toEqual(resolveStatus("expense", "published"));
  });
});
