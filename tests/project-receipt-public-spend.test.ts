import { describe, expect, it } from "vitest";
import { withProjectReceiptSpend } from "../src/domain/project-public-details";
import type { ProjectDetails } from "../src/domain/fixture";

const base = { budgetSpentCents: 999_999 } as unknown as ProjectDetails;

describe("public project receipt spend", () => {
  it("keeps only published receipts and sums only their amounts", () => {
    const details = {
      ...base,
      linkedReceipts: ["R-PUB-1", "R-DRAFT", "R-PUB-2"],
    } as ProjectDetails;
    const amounts = new Map([
      ["R-PUB-1", 1_000],
      ["R-PUB-2", 2_500],
    ]);
    const result = withProjectReceiptSpend(details, amounts);
    expect(result.linkedReceipts).toEqual(["R-PUB-1", "R-PUB-2"]);
    expect(result.budgetSpentCents).toBe(3_500);
    expect(JSON.stringify(result)).not.toContain("R-DRAFT");
  });

  it("never falls back to the stored total when no linked receipt is published", () => {
    const details = { ...base, linkedReceipts: ["R-DRAFT"] } as ProjectDetails;
    const result = withProjectReceiptSpend(details, new Map());
    expect(result.linkedReceipts).toEqual([]);
    expect(result.budgetSpentCents).toBe(0);
  });

  it("drops a legacy scalar receipt that is not published", () => {
    const details = { ...base, linkedReceipt: "R-DRAFT" } as unknown as ProjectDetails;
    const result = withProjectReceiptSpend(details, new Map()) as ProjectDetails & {
      linkedReceipt?: string;
    };
    expect(result.linkedReceipt).toBeUndefined();
    expect(result.linkedReceipts).toEqual([]);
    expect(result.budgetSpentCents).toBe(0);
  });

  it("leaves projects without linked receipts unchanged", () => {
    const details = { ...base } as ProjectDetails;
    expect(withProjectReceiptSpend(details, new Map())).toBe(details);
  });
});
