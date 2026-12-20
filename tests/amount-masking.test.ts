import { describe, expect, it } from "vitest";
import {
  publicAmount,
  publicProject,
  publicProjectCard,
  publicPublication,
} from "../src/domain/amount-masking";
import { CURRENT_PUBLICATION } from "../src/domain/public-board-fixture";
import {
  DEFAULT_SITE_SETTINGS,
  parseSiteSettings,
  siteSettingsToRow,
  validateSiteSettings,
} from "../src/domain/site-settings";

describe("public amount privacy", () => {
  it.each([
    [13500000, "leading", "₱1**,***.**"],
    [773520, "leading", "₱7,***.**"],
    [13500000, "thousands", "₱135,***.**"],
    [773520, "thousands", "₱7,***.**"],
    [13500000, "all", "₱***,***.**"],
    [773520, "all", "₱*,***.**"],
    [13500000, "off", "₱135,000.00"],
    [0, "leading", "₱0.**"],
    [-123456789, "leading", "-₱1,***,***.**"],
    [99999, "thousands", "₱***.**"],
    [0, "thousands", "₱***.**"],
    [-1200, "thousands", "-₱***.**"],
  ] as const)("formats %i in %s mode", (cents, mode, display) => {
    expect(publicAmount(cents, mode).text).toBe(display);
  });

  it("defaults missing and corrupt settings to leading but rejects corrupt writes", () => {
    expect(parseSiteSettings({}).amountMasking).toBe("leading");
    expect(parseSiteSettings({ amount_masking: "bogus" }).amountMasking).toBe("leading");
    expect(validateSiteSettings({ ...DEFAULT_SITE_SETTINGS, amountMasking: "bogus" }).ok).toBe(
      false,
    );
  });

  it("projects all monetary fields before serialization while preserving exact shares", () => {
    const projected = publicPublication(CURRENT_PUBLICATION);
    const serialized = JSON.stringify(projected);
    expect(serialized).not.toMatch(/13500000|135,000|773520|7,735|823520|8,235/);
    const amounts = [
      ...Object.values(projected.funds).filter((value) => typeof value === "object" && value),
      ...projected.expenses.map((expense) => expense.amountCents),
      ...projected.projects.flatMap((project) =>
        project.details?.budgetSpentCents ? [project.details.budgetSpentCents] : [],
      ),
    ];
    for (const amount of amounts) expect(amount).not.toHaveProperty("cents");
    const rawShare =
      (CURRENT_PUBLICATION.expenses
        .filter((e) => e.category === projected.finance.categories[0].category)
        .reduce((sum, e) => sum + e.amountCents, 0) /
        CURRENT_PUBLICATION.expenses.reduce((sum, e) => sum + e.amountCents, 0)) *
      100;
    expect(projected.finance.categories[0].share).toBe(Math.round(rawShare * 10) / 10);
    const ratios = [
      ...projected.finance.categories.map((category) => category.share),
      projected.finance.availablePct,
      projected.finance.outflowPct,
      projected.finance.committedPct,
    ].filter((value): value is number => value !== null);
    for (const ratio of ratios) expect(Math.round(ratio * 10) / 10).toBe(ratio);
    expect(JSON.stringify(publicPublication(CURRENT_PUBLICATION, "off"))).toContain("135,000.00");
    expect(CURRENT_PUBLICATION.funds.availableCents).toBe(823520);
  });

  it.each([
    [false, false, false],
    [false, true, true],
    [true, false, true],
    [true, true, true],
  ])(
    "projects the client payload with story=%s and card metadata=%s",
    (detailsPublic, cardMetaPublic, showMeta) => {
      const [source] = CURRENT_PUBLICATION.projects;
      const project = {
        ...source,
        detailsPublic,
        cardMetaPublic,
        details: {
          ...source.details!,
          owner: "Committee marker",
          timeline: "Timeline marker",
          sdgs: "SDG 4",
          description: "Story marker",
          budgetPlannedCents: 7654321,
          budgetSpentCents: 1234567,
          linkedReceipts: ["receipt-marker"],
          photos: ["/evidence-marker.jpg"],
          documents: [
            { id: "document-marker", label: "Label marker", filePath: "/document-marker.pdf" },
          ],
        },
      };
      const projection = publicPublication({ ...CURRENT_PUBLICATION, projects: [project] }, "off");
      const serialized = JSON.stringify(projection.projects);
      expect(projection.projects[0].summary).toBe(source.summary);
      expect(projection.projects[0].details).toEqual({
        sdgs: "SDG 4",
        ...(showMeta
          ? {
              owner: "Committee marker",
              timeline: "Timeline marker",
              budgetSpentCents: publicAmount(1234567, "off"),
            }
          : {}),
      });
      expect(serialized).not.toMatch(
        /Story marker|evidence-marker|document-marker|receipt-marker|7654321/,
      );
      expect(projection.projectDocumentLinks).toEqual(
        detailsPublic ? [{ receipts: ["receipt-marker"], documentIds: ["document-marker"] }] : [],
      );
    },
  );

  it("uses SQL cardBudgetSpentCents only for hidden-page card metadata without trusting unlinked raw spend", () => {
    const [source] = CURRENT_PUBLICATION.projects;
    const unlinkedRaw = {
      ...source,
      detailsPublic: false,
      cardMetaPublic: true,
      details: {
        ...source.details!,
        linkedReceipts: [],
        linkedReceipt: undefined,
        budgetSpentCents: 1234567,
      },
    };
    expect(publicProjectCard(unlinkedRaw, "off").details?.budgetSpentCents).toEqual(
      publicAmount(0, "off"),
    );

    const sqlCardOnly = {
      ...unlinkedRaw,
      details: { ...unlinkedRaw.details, budgetSpentCents: 0 },
      cardBudgetSpentCents: 1234567,
    };
    for (const mode of ["leading", "thousands", "all", "off"] as const) {
      const card = publicProjectCard(sqlCardOnly, mode);
      expect(card).not.toHaveProperty("cardBudgetSpentCents");
      expect(card.details).not.toHaveProperty("linkedReceipts");
      expect(card.details).not.toHaveProperty("linkedReceipt");
      expect(card.details?.budgetSpentCents).toEqual(publicAmount(1234567, mode));
      if (mode !== "off") {
        expect(card.details?.budgetSpentCents).not.toHaveProperty("cents");
        expect(JSON.stringify(card)).not.toContain("1234567");
      }
    }
    const pubMasked = publicPublication(
      { ...CURRENT_PUBLICATION, projects: [sqlCardOnly] },
      "leading",
    );
    expect(pubMasked.projects[0]?.details?.budgetSpentCents).toEqual(
      publicAmount(1234567, "leading"),
    );
    expect(pubMasked.projectDocumentLinks).toEqual([]);
    expect(JSON.stringify(pubMasked.projects)).not.toContain("1234567");

    const hiddenAll = publicProjectCard({ ...sqlCardOnly, cardMetaPublic: false }, "off");
    expect(hiddenAll.details).toEqual({ sdgs: source.details!.sdgs });

    const pagePublic = {
      ...sqlCardOnly,
      detailsPublic: true,
      details: {
        ...source.details!,
        budgetPlannedCents: 2500000,
        budgetSpentCents: 1234567,
        linkedReceipts: ["OR-PUBLIC-1"],
      },
    };
    expect(
      publicProjectCard({ ...sqlCardOnly, detailsPublic: true }, "off").details?.budgetSpentCents,
    ).toEqual(publicAmount(0, "off"));
    for (const mode of ["leading", "thousands", "all", "off"] as const) {
      const story = publicProject(pagePublic, mode);
      expect(story).not.toHaveProperty("cardBudgetSpentCents");
      expect(story.details?.budgetPlannedCents).toEqual(publicAmount(2500000, mode));
      expect(story.details?.budgetSpentCents).toEqual(publicAmount(1234567, mode));
      expect(story.details?.budgetVariance).toEqual(publicAmount(2500000 - 1234567, mode));
      if (mode !== "off") {
        expect(story.details?.budgetPlannedCents).not.toHaveProperty("cents");
        expect(story.details?.budgetSpentCents).not.toHaveProperty("cents");
        expect(story.details?.budgetVariance).not.toHaveProperty("cents");
        expect(JSON.stringify(story)).not.toMatch(/2500000|1234567|1265433/);
      }
    }
  });

  it.each(["leading", "thousands", "all", "off"] as const)(
    "round trips the %s storage value",
    (mode) => {
      expect(
        parseSiteSettings(siteSettingsToRow({ ...DEFAULT_SITE_SETTINGS, amountMasking: mode }))
          .amountMasking,
      ).toBe(mode);
    },
  );

  it("keeps existing project percentage rounding and negative-spend handling", () => {
    const project = CURRENT_PUBLICATION.projects.find((item) => item.details)!;
    expect(
      publicProject({
        ...project,
        details: { ...project.details!, budgetPlannedCents: 2000, budgetSpentCents: 1641 },
      }).details?.spendShare,
    ).toBe("82.1%");
    expect(
      publicProject({ ...project, details: { ...project.details!, budgetSpentCents: -1 } }).details
        ?.spendShare,
    ).toBeNull();
  });

  it("describes hidden amounts without reading asterisks", () => {
    expect(publicAmount(13500000).accessible).toBe(
      "Amount hidden, six-figure amount starting with 1",
    );
    expect(publicAmount(13500000, "thousands").accessible).toBe(
      "Amount hidden, about 135 thousand pesos",
    );
    expect(publicAmount(13500000, "all").accessible).toBe("Amount hidden");
  });
});

describe("financial ratios preserve deficits and overspending", () => {
  it.each(["leading", "thousands", "all", "off"] as const)(
    "retains signed ratios in %s mode without changing amount privacy",
    (mode) => {
      const projected = publicPublication(
        {
          ...CURRENT_PUBLICATION,
          funds: {
            ...CURRENT_PUBLICATION.funds,
            openingCents: 10000,
            inflowCents: 0,
            outflowCents: 12500,
            committedCents: 500,
            availableCents: -3000,
          },
        },
        mode,
      );
      expect(projected.finance.outflowPct).toBe(125);
      expect(projected.finance.availablePct).toBe(-30);
      expect(projected.finance.committedPct).toBe(5);
      if (mode !== "off") expect(projected.funds.availableCents).not.toHaveProperty("cents");
    },
  );
});

it.each([0, -100, null])("keeps ratios unavailable for source %s", (openingCents) => {
  const projected = publicPublication({
    ...CURRENT_PUBLICATION,
    funds: {
      ...CURRENT_PUBLICATION.funds,
      openingCents,
      inflowCents: 0,
    },
  });
  expect(projected.finance.availablePct).toBeNull();
  expect(projected.finance.outflowPct).toBeNull();
  expect(projected.finance.committedPct).toBeNull();
});
it("rounds signed and over-100 fractional ratios to one decimal", () => {
  const projected = publicPublication({
    ...CURRENT_PUBLICATION,
    funds: {
      ...CURRENT_PUBLICATION.funds,
      openingCents: 10000,
      inflowCents: 0,
      availableCents: -1234,
      outflowCents: 11234,
      committedCents: null,
    },
  });
  expect(projected.finance.availablePct).toBe(-12.3);
  expect(projected.finance.outflowPct).toBe(112.3);
  expect(projected.finance.committedPct).toBeNull();
});
