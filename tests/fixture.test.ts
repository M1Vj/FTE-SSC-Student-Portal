import { describe, expect, it } from "vitest";
import {
  ADMIN_RECORDS,
  EXPENSES,
  type Expense,
  FINANCE_DOCUMENTS,
  FIXTURE_VERSION,
  FUNDS,
  LATEST_EXPENSE,
  MESSAGES,
  MEETINGS,
  OFFICERS,
  OFFICER_MEETINGS,
  OFFICIAL_RECORDS,
  ORG,
  PROJECTS,
  REPORTS,
  formatMoney,
} from "@/domain/fixture";
import { validatePublicBoardDataset } from "@/domain/public-board";
import { PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import {
  adminRecordStatusCounts,
  calculatedBalanceCents,
  isProjectInteractive,
  messageCounts,
  officerCount,
  projectBySlug,
  projectsForStatus,
  projectStatusCounts,
  publishedProjects,
  publishedReports,
  reconcileFunds,
  totalExpenseCents,
} from "@/domain/selectors";
import { fixtureRepository } from "@/domain/repository";

describe("finance selectors", () => {
  it("totals the thirteen published expense rows exactly", () => {
    expect(EXPENSES).toHaveLength(13);
    expect(totalExpenseCents()).toBe(11_126_480);
    expect(formatMoney(totalExpenseCents())).toBe("₱111,264.80");
  });

  it("reconciles opening amount, expenses, and available balance", () => {
    expect(calculatedBalanceCents()).toBe(FUNDS.availableCents);
    expect(reconcileFunds()).toBe(true);
  });

  it("points the latest-expense export at the newest posted row", () => {
    expect(LATEST_EXPENSE?.receipt).toBe("OR-2026-029");
    expect(LATEST_EXPENSE?.posted).toBe("06 Nov");
  });

  it("types the latest-expense export as possibly undefined on an empty ledger", () => {
    const emptyLedger: readonly Expense[] = [];
    const latestOfEmpty: Expense | undefined = emptyLedger[emptyLedger.length - 1];
    expect(latestOfEmpty).toBeUndefined();
    expect(LATEST_EXPENSE).toBeDefined();
  });

  it("types the latest inbox message as possibly undefined on an empty inbox", () => {
    const emptyInbox: readonly (typeof MESSAGES)[number][] = [];
    const latestOfEmpty: (typeof MESSAGES)[number] | undefined = emptyInbox[0];
    expect(latestOfEmpty).toBeUndefined();
    expect(MESSAGES.length).toBeGreaterThan(0);
  });
});

describe("project visibility selectors", () => {
  it("exposes every published project with details as interactive", () => {
    for (const project of PROJECTS) {
      expect(isProjectInteractive(project.id)).toBe(true);
    }
  });

  it("selects statuses without changing the canonical fixture", () => {
    expect(projectsForStatus("Ongoing").map((project) => project.id)).toEqual([
      "PROJ-2026-002",
      "PROJ-2026-005",
      "PROJ-2026-008",
    ]);
    expect(projectsForStatus("All")).toHaveLength(PROJECTS.length);
  });

  it("resolves published projects from fixture-owned slugs", () => {
    expect(publishedProjects().map((project) => project.slug)).toEqual([
      "project-basa",
      "teaching-laboratory-revitalization",
      "peer-mentoring-hub",
      "learning-access-toolkit",
      "digital-portfolio-lab",
      "community-teaching-clinic",
      "student-accessibility-wayfinding",
      "practice-teaching-exchange",
    ]);
    expect(projectBySlug("project-basa")?.id).toBe("PROJ-2026-001");
    expect(projectBySlug("teaching-laboratory-revitalization")?.published).toBe(true);
    expect(projectBySlug("missing-project")).toBeUndefined();
  });
});

describe("populated canonical fixture", () => {
  it("keeps the published/admin document libraries populated", () => {
    expect(FINANCE_DOCUMENTS).toHaveLength(9);
    // Loop-dedupe-r22: 4 -> 3 after removing duplicate RS-2026-08-01 from
    // OFFICIAL_RECORDS (true duplicate of RS-CUR-001).
    expect(OFFICIAL_RECORDS).toHaveLength(3);
    expect(REPORTS).toHaveLength(4);
    expect(ADMIN_RECORDS).toHaveLength(19);
    expect(adminRecordStatusCounts()).toEqual({ Published: 17, Archived: 1, Draft: 1 });
    expect(publishedReports()).toHaveLength(4);
  });

  it("keeps Project Basa detail and accountability complete", () => {
    expect(PROJECTS[0].details?.budgetPlannedCents).toBe(1_832_050);
    expect(PROJECTS[0].details?.accomplishment).toHaveLength(3);
    expect(PROJECTS[0].details?.photos).toHaveLength(6);
    expect(OFFICERS).toHaveLength(4);
    expect(MEETINGS).toHaveLength(10);
    expect(OFFICERS.map((officer) => officer.percentage)).toEqual([100, 90, 80, 70]);
    expect(messageCounts()).toEqual({ New: 1, "In review": 1, Resolved: 1 });
    expect(officerCount()).toBe(4);
    expect(projectStatusCounts()).toEqual({ Completed: 3, Ongoing: 3, Proposed: 2 });
    expect(MESSAGES).toHaveLength(3);
  });

  it("keeps the expanded project rail deterministic and fully populated", () => {
    const expectedIds = [
      "PROJ-2026-001",
      "PROJ-2026-002",
      "PROJ-2026-003",
      "PROJ-2026-004",
      "PROJ-2026-005",
      "PROJ-2026-006",
      "PROJ-2026-007",
      "PROJ-2026-008",
    ];

    expect(PROJECTS.map((project) => project.id)).toEqual(expectedIds);
    expect(new Set(PROJECTS.map((project) => project.id)).size).toBe(PROJECTS.length);
    expect(new Set(PROJECTS.map((project) => project.slug)).size).toBe(PROJECTS.length);
    expect(PROJECTS.every((project) => project.published && project.details)).toBe(true);
    expect(
      PROJECTS.every((project) => {
        const details = project.details;
        return Boolean(
          details &&
            details.description &&
            details.objectives.length > 0 &&
            details.owner &&
            details.timeline &&
            details.sdgs &&
            details.currentStatus &&
            details.accomplishment.length > 0 &&
            details.photos.length > 0 &&
            details.documents.length > 0,
        );
      }),
    ).toBe(true);
  });

  it("exposes every concept-note collection through one repository boundary", async () => {
    await expect(fixtureRepository.listExpenses()).resolves.toHaveLength(13);
    await expect(fixtureRepository.listProjects()).resolves.toHaveLength(8);
    await expect(fixtureRepository.listFinanceDocuments()).resolves.toHaveLength(9);
    await expect(fixtureRepository.listOfficers()).resolves.toHaveLength(4);
    // Loop-dedupe-r22: 4 -> 3 after removing duplicate RS-2026-08-01 from
    // OFFICIAL_RECORDS (true duplicate of RS-CUR-001).
    await expect(fixtureRepository.listOfficialRecords()).resolves.toHaveLength(3);
    await expect(fixtureRepository.listReports()).resolves.toHaveLength(4);
    await expect(fixtureRepository.listAdminRecords()).resolves.toHaveLength(19);
    await expect(fixtureRepository.listMessages()).resolves.toHaveLength(3);
  });

  it("returns officer meetings as a frozen copy so caller mutation cannot corrupt the fixture", async () => {
    const first = await fixtureRepository.getOfficerMeetings();
    const key = Object.keys(first)[0] as string;
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first[key])).toBe(true);
    expect(() => {
      (first as unknown as Record<string, string[]>)[key].push("Present");
    }).toThrow();
    const second = await fixtureRepository.getOfficerMeetings();
    expect(second).toEqual(OFFICER_MEETINGS);
    expect(second).not.toBe(OFFICER_MEETINGS);
    expect(second).not.toBe(first);
  });
});

describe("fixture version manifest", () => {
  it("pins a calendar-versioned manifest the document generator asserts", () => {
    expect(FIXTURE_VERSION).toMatch(/^\d{4}\.\d{2}\.\d+$/);
  });
});

describe("repository parity (page-level reads, same values)", () => {
  it("serves every legacy read through the repository with identical values", async () => {
    await expect(fixtureRepository.getOrg()).resolves.toBe(ORG);
    await expect(fixtureRepository.listExpenses()).resolves.toBe(EXPENSES);
    await expect(fixtureRepository.listProjects()).resolves.toBe(PROJECTS);
    await expect(fixtureRepository.listFinanceDocuments()).resolves.toBe(FINANCE_DOCUMENTS);
    await expect(fixtureRepository.listOfficers()).resolves.toBe(OFFICERS);
    await expect(fixtureRepository.listOfficialRecords()).resolves.toBe(OFFICIAL_RECORDS);
    await expect(fixtureRepository.listReports()).resolves.toBe(REPORTS);
    await expect(fixtureRepository.listAdminRecords()).resolves.toBe(ADMIN_RECORDS);
    await expect(fixtureRepository.listMessages()).resolves.toBe(MESSAGES);
    await expect(fixtureRepository.listMeetings()).resolves.toBe(MEETINGS);
  });

  it("resolves the default board identically to an explicit current-term request", async () => {
    const current = await fixtureRepository.getCurrentPublishedTerm();
    expect(current?.slug).toBeTruthy();
    const implicit = await fixtureRepository.getPublicBoard();
    const explicit = await fixtureRepository.getPublicBoard(current?.slug);
    expect(implicit.state).toBe("ready");
    expect(explicit.state).toBe("ready");
    if (implicit.state !== "ready" || explicit.state !== "ready") return;
    // Request-echo fields intentionally differ; the resolved board must not.
    expect({ ...implicit, requestedTermSlug: undefined }).toEqual({
      ...explicit,
      requestedTermSlug: undefined,
    });
  });
});

describe("money invariants (centavo-integer)", () => {
  it("keeps every monetary amount an exact non-negative integer", () => {
    const maybeCents: readonly (number | null | undefined)[] = [
      ...Object.values(FUNDS),
      ...EXPENSES.map((expense) => expense.amountCents),
      ...PROJECTS.flatMap((project) => [
        project.details?.budgetPlannedCents,
        project.details?.budgetSpentCents,
      ]),
      ...PUBLIC_BOARD_FIXTURE.publications.flatMap((publication) => [
        publication.funds.openingCents,
        publication.funds.inflowCents,
        publication.funds.outflowCents,
        publication.funds.committedCents,
        publication.funds.availableCents,
        ...publication.expenses.map((expense) => expense.amountCents),
      ]),
    ];
    const amounts = maybeCents.filter(
      (amount): amount is number => amount !== null && amount !== undefined,
    );
    expect(amounts.length).toBeGreaterThan(0);
    for (const amount of amounts) {
      expect(Number.isInteger(amount)).toBe(true);
      expect(amount).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("term boundary invariants", () => {
  it("accepts the canonical dataset so every term-owned record resolves to a known term", () => {
    expect(() => validatePublicBoardDataset(PUBLIC_BOARD_FIXTURE)).not.toThrow();
  });

  it("keeps every attendance row aligned to the meeting schedule", () => {
    for (const [officerId, row] of Object.entries(OFFICER_MEETINGS)) {
      expect(row, officerId).toHaveLength(MEETINGS.length);
    }
  });
});

describe("slug invariants", () => {
  it("keeps project slugs url-safe", () => {
    for (const project of PROJECTS) {
      expect(project.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it("scopes term slugs uniquely within the council", async () => {
    const terms = await fixtureRepository.getPublishedTerms();
    const scoped = terms.map((term) => `${term.councilId}:${term.slug}`);
    expect(new Set(scoped).size).toBe(scoped.length);
  });
});
