import { describe, expect, it } from "vitest";
import {
  COUNCIL_ID,
  CURRENT_PUBLICATION,
  CURRENT_TERM_ID,
  HISTORICAL_TERM_SLUG,
  HISTORICAL_PUBLICATION,
  MIDYEAR_PUBLICATION,
  PUBLIC_BOARD_FIXTURE,
  PUBLIC_TERMS,
  CURRENT_TERM_SLUG,
  MIDYEAR_TERM_SLUG,
} from "@/domain/public-board-fixture";
import {
  resolveProjectStory,
  resolvePublicBoard,
  validatePublicBoardDataset,
  freezePublicBoardValue,
  type FundsSnapshot,
  type PublicBoardDataset,
} from "@/domain/public-board";
import { createTransparencyRepository, fixtureRepository } from "@/domain/repository";
import { OFFICER_MEETINGS, OFFICERS, PROJECTS } from "@/domain/fixture";
import { calculatedBalanceCents, reconcileFunds, totalExpenseCents } from "@/domain/selectors";
import { readProjectReceipts } from "@/domain/project-receipts";

it("validates the effective Spent amount and requires a public note for an override", () => {
  const funds = {
    ...CURRENT_PUBLICATION.funds,
    outflowCents: 10_500_000,
    availableCents: 1_450_000,
    spentOverrideCents: 10_500_000,
    spentNote: "Includes reconciled late posting.",
  };
  const validate = (snapshot: FundsSnapshot) =>
    validatePublicBoardDataset({
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication) =>
        publication.id === CURRENT_PUBLICATION.id
          ? { ...publication, funds: snapshot }
          : publication,
      ),
    });
  expect(() => validate(funds)).not.toThrow();
  expect(calculatedBalanceCents(funds, CURRENT_PUBLICATION.expenses)).toBe(1_450_000);
  expect(reconcileFunds(funds, CURRENT_PUBLICATION.expenses)).toBe(true);
  expect(() => validate({ ...funds, spentNote: "  " })).toThrow("invalid Spent override");
  expect(() => validate({ ...funds, availableCents: 0 })).toThrow(
    "funds equation does not reconcile",
  );
  expect(() => validate({ ...funds, spentOverrideCents: undefined, spentNote: undefined })).toThrow(
    "published expenses do not equal outflow",
  );
});

describe("public board term resolution", () => {
  it("exposes three council-scoped publication-backed terms through the repository", async () => {
    const terms = await fixtureRepository.getPublishedTerms();

    expect(terms).toHaveLength(3);
    expect(terms.map((term) => term.slug)).toEqual(
      expect.arrayContaining([CURRENT_TERM_SLUG, HISTORICAL_TERM_SLUG]),
    );
    expect(terms.some((term) => term.name === "Midyear")).toBe(true);
    expect(new Set(terms.map((term) => term.id)).size).toBe(terms.length);
    expect(new Set(terms.map((term) => term.slug)).size).toBe(terms.length);
    expect(PUBLIC_BOARD_FIXTURE.publications).toHaveLength(3);
    expect(
      new Set(PUBLIC_BOARD_FIXTURE.publications.map((publication) => publication.id)).size,
    ).toBe(PUBLIC_BOARD_FIXTURE.publications.length);
    await expect(fixtureRepository.getCurrentPublishedTerm()).resolves.toMatchObject({
      slug: CURRENT_TERM_SLUG,
      publicationStatus: "published",
      isCurrent: true,
    });
  });

  it("defaults to the configured current published term", async () => {
    const result = await fixtureRepository.getPublicBoard();

    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    expect(result.councilId).toBe(COUNCIL_ID);
    expect(result.requestedTermFound).toBe(true);
    expect(result.term.slug).toBe(CURRENT_TERM_SLUG);
    expect(result.term.isCurrent).toBe(true);
    expect(result.publication.termId).toBe(result.term.id);
  });

  it("honors an explicitly requested historical term", async () => {
    const result = await fixtureRepository.getPublicBoard(HISTORICAL_TERM_SLUG);

    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    expect(result.requestedTermFound).toBe(true);
    expect(result.term.slug).toBe(HISTORICAL_TERM_SLUG);
    expect(result.term.isCurrent).toBe(false);
    expect(result.publication.termId).toBe(result.term.id);
  });

  it("honors an explicit published term even when no current pointer exists", () => {
    const historicalOnly: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      currentTermId: undefined,
      publications: PUBLIC_BOARD_FIXTURE.publications.filter(
        (publication) => publication.termId !== PUBLIC_BOARD_FIXTURE.currentTermId,
      ),
    };

    const result = resolvePublicBoard(historicalOnly, HISTORICAL_TERM_SLUG);
    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    expect(result.term.slug).toBe(HISTORICAL_TERM_SLUG);
    expect(result.requestedTermFound).toBe(true);
  });

  it("falls back to current for an unknown term without losing the request", async () => {
    const result = await fixtureRepository.getPublicBoard("ay-missing");

    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    expect(result.requestedTermSlug).toBe("ay-missing");
    expect(result.requestedTermFound).toBe(false);
    expect(result.term.slug).toBe(CURRENT_TERM_SLUG);
  });

  it("returns no-current-publication when no term is configured as current", () => {
    const noCurrent: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      currentTermId: undefined,
      publications: PUBLIC_BOARD_FIXTURE.publications.filter(
        (publication) => publication.termId === PUBLIC_BOARD_FIXTURE.currentTermId,
      ),
    };

    const result = resolvePublicBoard(noCurrent);
    expect(result).toEqual({
      state: "no-current-publication",
      councilId: COUNCIL_ID,
      terms: expect.any(Array),
    });
    expect(result.terms.map((term) => term.slug)).toEqual([CURRENT_TERM_SLUG]);
    expect(result).not.toHaveProperty("term");
    expect(result).not.toHaveProperty("publication");
  });

  it("does not let a legacy isCurrent marker configure a current term", () => {
    const markerOnlyDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      currentTermId: undefined,
      terms: PUBLIC_TERMS.map((term, index) => ({ ...term, isCurrent: index === 0 })),
    } as unknown as PublicBoardDataset;

    expect(resolvePublicBoard(markerOnlyDataset).state).toBe("no-current-publication");
  });

  const markerOnlyTermInput: PublicBoardDataset["terms"][number] = {
    ...PUBLIC_TERMS[0],
    // @ts-expect-error legacy isCurrent markers are not accepted in term input configuration
    isCurrent: true,
  };
  void markerOnlyTermInput;

  it("uses the canonical academic-year, date, and semester vocabulary", () => {
    const term = PUBLIC_TERMS[0] as unknown as Record<string, unknown>;

    expect(term.academicYear).toBe("2026-2027");
    expect(term.startsOn).toBe("2026-08-01");
    expect(term.endsOn).toBe("2026-12-19");
    expect(term.name).toBe("First Semester");
    expect(term).not.toHaveProperty("AY");
    expect(term).not.toHaveProperty("dates");
  });

  it("rejects malformed semester names and dates", () => {
    const malformed = {
      ...PUBLIC_BOARD_FIXTURE,
      terms: PUBLIC_TERMS.map((term, index) =>
        index === 0 ? { ...term, name: "Summer", startsOn: "", endsOn: "not-a-date" } : term,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(malformed)).toThrow(/incomplete|name|date|semester/i);
  });

  it("rejects a configured current pointer that does not identify a term", () => {
    const duplicateCurrent: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      currentTermId: "term-that-does-not-exist",
    };

    expect(() => validatePublicBoardDataset(duplicateCurrent)).toThrow(/current term/i);
  });

  it("rejects a configured current term without a matching publication", () => {
    const missingPublication: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.filter(
        (publication) => publication.termId !== PUBLIC_BOARD_FIXTURE.currentTermId,
      ),
    };

    expect(() => validatePublicBoardDataset(missingPublication)).toThrow(/publication/i);
  });

  it("rejects duplicate scoped term slugs", () => {
    const duplicateSlug: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      terms: [...PUBLIC_TERMS, { ...PUBLIC_TERMS[1], id: "term-duplicate" }],
    };

    expect(() => validatePublicBoardDataset(duplicateSlug)).toThrow(/slug/i);
  });

  it("rejects a publication whose council or term does not match", () => {
    const mismatch: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0 ? { ...publication, councilId: "other-council" } : publication,
      ),
    };

    expect(() => validatePublicBoardDataset(mismatch)).toThrow(/council|term/i);
  });
});

describe("audit publication coverage", () => {
  it("publishes funded current balances with positive inflow and commitments", () => {
    const current = PUBLIC_BOARD_FIXTURE.publications.find(
      (publication) => publication.termId === CURRENT_TERM_ID,
    );
    if (!current) throw new Error("fixture current publication missing");
    const { funds } = current;

    expect(funds.inflowCents).toBeGreaterThan(0);
    expect(funds.committedCents).toBeGreaterThan(0);
    expect(funds.openingCents! + funds.inflowCents!).toBe(
      funds.outflowCents! + funds.committedCents! + funds.availableCents!,
    );
  });

  it("keeps the legacy project collection fully published and status-aware", () => {
    expect(PROJECTS).toHaveLength(8);
    expect(PROJECTS.map((project) => project.id)).toEqual([
      "PROJ-2026-001",
      "PROJ-2026-002",
      "PROJ-2026-003",
      "PROJ-2026-004",
      "PROJ-2026-005",
      "PROJ-2026-006",
      "PROJ-2026-007",
      "PROJ-2026-008",
    ]);
    expect(new Set(PROJECTS.map((project) => project.id)).size).toBe(PROJECTS.length);
    expect(new Set(PROJECTS.map((project) => project.slug)).size).toBe(PROJECTS.length);
    expect(PROJECTS.every((project) => project.published && project.details)).toBe(true);

    for (const project of PROJECTS) {
      const details = project.details;
      if (!details) continue;
      if (project.status === "Completed") {
        expect(details.budgetSpentCents).toBe(details.budgetPlannedCents);
      } else {
        expect(details.budgetSpentCents).toBeLessThan(details.budgetPlannedCents);
      }
    }
  });

  it("keeps every current project ordered, term-owned, and story-ready", async () => {
    const current = PUBLIC_BOARD_FIXTURE.publications.find(
      (publication) => publication.termId === CURRENT_TERM_ID,
    );
    if (!current) throw new Error("fixture current publication missing");

    expect(current.projects).toHaveLength(8);
    expect(current.projects.map((project) => project.id)).toEqual(
      PROJECTS.map((project) => project.id),
    );
    expect(current.projects.every((project) => project.termId === CURRENT_TERM_ID)).toBe(true);
    expect(current.projects.every((project) => project.published && project.details)).toBe(true);

    for (const project of current.projects) {
      await expect(
        fixtureRepository.getProjectStory(project.slug, CURRENT_TERM_SLUG),
      ).resolves.toMatchObject({ state: "ready", project: { id: project.id } });
    }
  });

  it("keeps every published project spend aligned with the sum of its linked receipts", () => {
    for (const publication of PUBLIC_BOARD_FIXTURE.publications) {
      for (const project of publication.projects) {
        const details = project.details;
        if (!details) continue;
        const receipts = readProjectReceipts(details);
        const expenses = publication.expenses.filter((expense) =>
          receipts.includes(expense.receipt),
        );
        expect(receipts.length).toBeGreaterThan(0);
        expect(expenses, `${project.slug} should resolve every linked receipt`).toHaveLength(
          receipts.length,
        );
        expect(details.budgetSpentCents).toBe(totalExpenseCents(expenses));
        if (project.status === "Completed") {
          expect(details.budgetSpentCents).toBe(details.budgetPlannedCents);
        } else {
          expect(details.budgetSpentCents).toBeLessThan(details.budgetPlannedCents);
        }
      }
    }
  });

  it("derives legacy officer counters from the attendance matrix", () => {
    for (const officer of OFFICERS) {
      const statuses = OFFICER_MEETINGS[officer.id];
      const present = statuses.filter((status) => status === "Present").length;
      const late = statuses.filter((status) => status === "Late").length;
      const excused = statuses.filter((status) => status === "Excused").length;
      const unexcused = statuses.filter((status) => status === "Unexcused").length;
      const attended = present + late;

      expect({ present, late, excused, unexcused }).toEqual({
        present: officer.present,
        late: officer.late,
        excused: officer.excused,
        unexcused: officer.unexcused,
      });
      expect(officer.attended).toBe(attended);
      expect(officer.total).toBe(statuses.length);
      expect(officer.percentage).toBe(Math.round((attended / statuses.length) * 100));
    }
  });

  it("treats unknown officer ids and short attendance rows as unrecorded", () => {
    // Mirrors the src/components/public/officer-accountability.tsx meeting-history
    // guard: const row = OFFICER_MEETINGS[officer.id]; row?.[index] ?? Unrecorded.
    expect(OFFICER_MEETINGS["UNKNOWN_OFFICER"]?.[0]).toBeUndefined();
    const officer = OFFICERS[0];
    expect(officer).toBeTruthy();
    if (!officer) return;
    const row = OFFICER_MEETINGS[officer.id];
    expect(row).toBeTruthy();
    if (!row) return;
    expect(row[row.length]).toBeUndefined();
  });

  it("publishes each snapshot after its dated evidence", () => {
    expect(Date.parse(CURRENT_PUBLICATION.publishedAt)).toBeGreaterThanOrEqual(
      Date.parse("2026-12-12T23:59:59.999Z"),
    );
    expect(Date.parse(HISTORICAL_PUBLICATION.publishedAt)).toBeGreaterThanOrEqual(
      Date.parse("2026-05-30T23:59:59.999Z"),
    );
    expect(Date.parse(MIDYEAR_PUBLICATION.publishedAt)).toBeGreaterThanOrEqual(
      Date.parse("2026-07-31T23:59:59.999Z"),
    );
  });

  it("publishes a complete Midyear snapshot with reconciled cross-links", async () => {
    const publication = MIDYEAR_PUBLICATION;
    const { funds } = publication;

    expect(funds.inflowCents).toBeGreaterThan(0);
    expect(funds.outflowCents).toBeGreaterThan(0);
    expect(funds.committedCents).toBeGreaterThan(0);
    expect(funds.openingCents! + funds.inflowCents!).toBe(
      funds.outflowCents! + funds.committedCents! + funds.availableCents!,
    );
    expect(publication.expenses.length).toBeGreaterThanOrEqual(4);
    expect(publication.expenses.reduce((total, expense) => total + expense.amountCents, 0)).toBe(
      funds.outflowCents,
    );
    expect(publication.financeDocuments.length).toBeGreaterThanOrEqual(4);
    expect(publication.people.length).toBeGreaterThanOrEqual(4);
    expect(publication.appointments.length).toBe(publication.people.length);
    expect(publication.meetings.length).toBeGreaterThanOrEqual(4);
    expect(publication.attendance.length).toBeGreaterThanOrEqual(
      publication.people.length * publication.meetings.length,
    );
    expect(publication.records.length).toBeGreaterThanOrEqual(4);
    expect(publication.reports.length).toBeGreaterThanOrEqual(4);
    expect(publication.reports).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "Evidence Index" })]),
    );

    expect(publication.projects.length).toBeGreaterThanOrEqual(4);
    expect(publication.projects.map((project) => project.status)).toEqual(
      expect.arrayContaining(["Completed", "Ongoing", "Proposed"]),
    );
    expect(publication.projects.every((project) => project.published && project.details)).toBe(
      true,
    );

    const evidenceIds = new Set([
      ...publication.expenses.map((expense) => expense.receipt),
      ...publication.financeDocuments.map((document) => document.id),
      ...publication.records.map((record) => record.id),
      ...publication.reports.map((report) => report.id),
    ]);
    const projectLinkedReceipts = new Set<string>();
    for (const project of publication.projects) {
      const details = project.details;
      if (!details) continue;
      const receipts = readProjectReceipts(details);
      const linkedExpenses = publication.expenses.filter((expense) =>
        receipts.includes(expense.receipt),
      );
      expect(receipts.length).toBeGreaterThan(0);
      expect(linkedExpenses, `${project.slug} should resolve every linked receipt`).toHaveLength(
        receipts.length,
      );
      expect(details.budgetSpentCents).toBe(totalExpenseCents(linkedExpenses));
      for (const receipt of receipts) projectLinkedReceipts.add(receipt);
      expect(details.documents.every((document) => evidenceIds.has(document.id))).toBe(true);
      expect(new Set(details.documents.map((document) => document.id)).size).toBe(
        details.documents.length,
      );
    }
    expect(projectLinkedReceipts).toEqual(
      new Set(publication.expenses.map((expense) => expense.receipt)),
    );

    const peopleIds = new Set(publication.people.map((person) => person.id));
    const meetingIds = new Set(publication.meetings.map((meeting) => meeting.id));
    expect(
      publication.appointments.every((appointment) => peopleIds.has(appointment.personId)),
    ).toBe(true);
    expect(
      publication.attendance.every(
        (attendance) => peopleIds.has(attendance.personId) && meetingIds.has(attendance.meetingId),
      ),
    ).toBe(true);

    const proposed = publication.projects.find((project) => project.status === "Proposed");
    expect(proposed).toBeDefined();
    if (!proposed) return;
    await expect(
      fixtureRepository.getProjectStory(proposed.slug, MIDYEAR_TERM_SLUG),
    ).resolves.toMatchObject({ state: "ready", project: { status: "Proposed" } });

    const serialized = JSON.stringify(publication);
    expect(serialized).not.toMatch(/mock|sample|synthetic|prototype/i);
    expect(serialized).not.toMatch(/updated|last.?change/i);
  });

  it("rejects dated evidence outside its owning term", () => {
    const invalid: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0
          ? {
              ...publication,
              expenses: publication.expenses.map((expense, expenseIndex) =>
                expenseIndex === 0 ? { ...expense, transacted: "31 Dec 2025" } : expense,
              ),
            }
          : publication,
      ),
    };

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/date|term/i);
  });

  function withProjectTimeline(timeline: string): PublicBoardDataset {
    return {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0
          ? {
              ...publication,
              projects: publication.projects.map((project, projectIndex) =>
                projectIndex === 0 && project.details
                  ? { ...project, details: { ...project.details, timeline } }
                  : project,
              ),
            }
          : publication,
      ),
    };
  }

  it("accepts a pasted minus sign between valid project dates", () => {
    const dataset = withProjectTimeline("03 Sep 2026−05 Sep 2026");
    expect(() => validatePublicBoardDataset(dataset)).not.toThrow();
  });

  it.each([
    ["31 Dec 2025–04 Sep 2026", /outside its owning term/],
    ["05 Sep 2026−03 Sep 2026", /starts after it ends/],
    ["31 Sep 2026−03 Oct 2026", /invalid evidence date/],
    ["03 Sepjunk 2026−05 Sep 2026", /unsupported evidence date format/],
    ["03 Sep 2026−05 Sepjunk 2026", /unsupported evidence date format/],
  ] as const)("rejects an invalid project timeline %s", (timeline, error) => {
    expect(() => validatePublicBoardDataset(withProjectTimeline(timeline))).toThrow(error);
  });

  it("validates month tokens strictly in evidence dates while accepting short, Sept, and full month names (#463)", () => {
    const withRecordDate = (date: string): PublicBoardDataset => ({
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0
          ? {
              ...publication,
              records: publication.records.map((record, recordIndex) =>
                recordIndex === 0 ? { ...record, date } : record,
              ),
            }
          : publication,
      ),
    });

    expect(() => validatePublicBoardDataset(PUBLIC_BOARD_FIXTURE)).not.toThrow();
    expect(() => validatePublicBoardDataset(withRecordDate("15 Sepjunk"))).toThrow(
      /unsupported evidence date format/,
    );
    expect(() => validatePublicBoardDataset(withRecordDate("15 Sepjunk 2026"))).toThrow(
      /unsupported evidence date format/,
    );
    expect(() => validatePublicBoardDataset(withRecordDate("15 Sept"))).not.toThrow();
    expect(() => validatePublicBoardDataset(withRecordDate("15 September"))).not.toThrow();
    expect(() =>
      validatePublicBoardDataset(withProjectTimeline("03 Sept 2026−05 September 2026")),
    ).not.toThrow();
  });

  it("rejects a publication snapshot dated before its latest evidence", () => {
    const invalid: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0 ? { ...publication, publishedAt: "2026-08-01T00:00:00.000Z" } : publication,
      ),
    };

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/publishedAt|chronology|evidence/i);
  });

  it("rejects publication timestamps that are not valid UTC instants", () => {
    const invalid: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0 ? { ...publication, publishedAt: "2026-02-30T09:00:00.000Z" } : publication,
      ),
    };

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/publishedAt|timestamp|valid/i);
  });

  it("checks published project spend against the sum of three receipts", () => {
    const linkedReceipts = ["OR-2026-040", "OR-2026-038", "OR-2026-037"];
    function dataset(budgetSpentCents: number): PublicBoardDataset {
      return {
        ...PUBLIC_BOARD_FIXTURE,
        publications: PUBLIC_BOARD_FIXTURE.publications.map((publication) =>
          publication.termId === CURRENT_TERM_ID
            ? {
                ...publication,
                projects: publication.projects.map((project) =>
                  project.slug === "project-basa" && project.details
                    ? {
                        ...project,
                        details: { ...project.details, linkedReceipts, budgetSpentCents },
                      }
                    : project,
                ),
              }
            : publication,
        ),
      };
    }
    expect(() => validatePublicBoardDataset(dataset(3_223_625))).not.toThrow();
    expect(() => validatePublicBoardDataset(dataset(3_223_624))).toThrow(/budgetSpent/);
  });

  it("rejects project spend that diverges from its linked receipt", () => {
    const invalid: PublicBoardDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 1
          ? {
              ...publication,
              projects: publication.projects.map((project, projectIndex) =>
                projectIndex === 1 && project.details
                  ? {
                      ...project,
                      details: {
                        ...project.details,
                        budgetSpentCents: project.details.budgetSpentCents + 1,
                      },
                    }
                  : project,
              ),
            }
          : publication,
      ),
    };

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/budgetSpent|linked receipt/i);
  });

  it("keeps every publication internally reconciled and receipt-linked", () => {
    const publications = PUBLIC_BOARD_FIXTURE.publications;
    const completeFunds = publications.filter((publication) =>
      Object.values(publication.funds).every((value) => value !== null),
    );

    expect(completeFunds.length).toBeGreaterThanOrEqual(2);

    for (const publication of publications) {
      const { funds, expenses } = publication;
      const expenseReceipts = new Set(expenses.map((expense) => expense.receipt));

      expect(new Set(expenses.map((expense) => expense.receipt)).size).toBe(expenses.length);
      expect(new Set(publication.projects.map((project) => project.id)).size).toBe(
        publication.projects.length,
      );
      expect(new Set(publication.projects.map((project) => project.slug)).size).toBe(
        publication.projects.length,
      );
      expect(totalExpenseCents(expenses)).toBe(funds.outflowCents ?? 0);

      if (
        funds.openingCents !== null &&
        funds.inflowCents !== null &&
        funds.outflowCents !== null &&
        funds.committedCents !== null &&
        funds.availableCents !== null
      ) {
        expect(funds.openingCents + funds.inflowCents).toBe(
          funds.outflowCents + funds.committedCents + funds.availableCents,
        );
        expect(reconcileFunds(funds, expenses)).toBe(true);
      } else {
        expect(expenses).toHaveLength(0);
      }

      for (const project of publication.projects) {
        for (const receipt of readProjectReceipts(project.details)) {
          expect(expenseReceipts.has(receipt)).toBe(true);
        }

        const knownEvidenceIds = new Set([
          ...publication.expenses.map((expense) => expense.receipt),
          ...publication.financeDocuments.map((document) => document.id),
          ...publication.records.map((record) => record.id),
          ...publication.reports.map((report) => report.id),
        ]);
        for (const document of project.details?.documents ?? []) {
          expect(knownEvidenceIds.has(document.id)).toBe(true);
        }
      }
    }
  });

  it("covers the meaningful project, attendance, record, and report states", () => {
    const publications = PUBLIC_BOARD_FIXTURE.publications;
    const current = publications.find((publication) => publication.termId === CURRENT_TERM_ID);
    const projectStatuses = new Set(
      publications.flatMap((publication) => publication.projects.map((project) => project.status)),
    );
    const attendanceStatuses = new Set(
      publications.flatMap((publication) =>
        publication.attendance.map((attendance) => attendance.status),
      ),
    );
    const recordTypes = publications.flatMap((publication) =>
      publication.records.map((record) => record.type),
    );
    const reportTypes = publications.flatMap((publication) =>
      publication.reports.map((report) => report.type),
    );

    expect(current).toBeDefined();
    expect(current?.projects.map((project) => project.status)).toEqual(
      expect.arrayContaining(["Completed", "Ongoing", "Proposed"]),
    );
    expect([...projectStatuses]).toEqual(
      expect.arrayContaining(["Completed", "Ongoing", "Proposed"]),
    );
    expect([...attendanceStatuses]).toEqual(
      expect.arrayContaining(["Present", "Late", "Excused", "Unexcused"]),
    );
    expect(
      publications.some((publication) =>
        publication.meetings.some((meeting) =>
          publication.people.some(
            (person) =>
              !publication.attendance.some(
                (attendance) =>
                  attendance.meetingId === meeting.id && attendance.personId === person.id,
              ),
          ),
        ),
      ),
    ).toBe(true);
    expect(recordTypes).toEqual(expect.arrayContaining(["Resolution", "Minutes"]));
    expect(recordTypes.some((type) => /executive order|memorandum/i.test(type))).toBe(true);
    expect(recordTypes.some((type) => /other/i.test(type))).toBe(true);
    for (const pattern of [/annual/i, /financial/i, /strategic/i, /transparency/i]) {
      expect(reportTypes.some((type) => pattern.test(type))).toBe(true);
    }
    expect(reportTypes).toContain("Evidence Index");
  });

  it("keeps dated evidence inside the selected publication window", () => {
    const monthNumbers: Record<string, number> = {
      jan: 0,
      feb: 1,
      mar: 2,
      apr: 3,
      may: 4,
      jun: 5,
      jul: 6,
      aug: 7,
      sep: 8,
      oct: 9,
      nov: 10,
      dec: 11,
    };
    const parseDate = (value: string, term: (typeof PUBLIC_TERMS)[number]) => {
      const match = value.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?\b/);
      if (!match) return undefined;
      const year = Number(match[3] ?? term.startsOn.slice(0, 4));
      const month = monthNumbers[match[2].slice(0, 3).toLowerCase()];
      if (!Number.isInteger(month)) return undefined;
      return new Date(Date.UTC(year, month, Number(match[1])));
    };

    for (const publication of PUBLIC_BOARD_FIXTURE.publications) {
      const term = PUBLIC_TERMS.find((candidate) => candidate.id === publication.termId);
      if (!term) throw new Error(`missing term for ${publication.id}`);
      const start = new Date(`${term.startsOn}T00:00:00.000Z`).getTime();
      const end = new Date(`${term.endsOn}T23:59:59.999Z`).getTime();
      const datedEvidence = [
        ...publication.expenses.flatMap((expense) => [expense.transacted, expense.posted]),
        ...publication.financeDocuments.map((document) => document.date),
        ...publication.meetings.map((meeting) => meeting.date),
        ...publication.records.map((record) => record.date),
        ...publication.reports.map((report) => report.date),
        ...publication.projects.flatMap(
          (project) =>
            project.details?.timeline.match(/\b\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}\b/g) ?? [],
        ),
      ];

      for (const value of datedEvidence) {
        const parsed = parseDate(String(value), term);
        expect(parsed, `${publication.id} has an unparsable date: ${String(value)}`).toBeDefined();
        expect(
          parsed?.getTime(),
          `${publication.id} date outside ${term.slug}: ${String(value)}`,
        ).toBeGreaterThanOrEqual(start);
        expect(
          parsed?.getTime(),
          `${publication.id} date outside ${term.slug}: ${String(value)}`,
        ).toBeLessThanOrEqual(end);
      }
    }
  });
});

describe("public publication integrity", () => {
  it("exposes a positive immutable revision and isolates term-owned collections", async () => {
    const current = await fixtureRepository.getPublicBoard(CURRENT_TERM_SLUG);
    const historical = await fixtureRepository.getPublicBoard(HISTORICAL_TERM_SLUG);

    expect(current.state).toBe("ready");
    expect(historical.state).toBe("ready");
    if (current.state !== "ready" || historical.state !== "ready") return;

    expect(current.publication.revision).toBeGreaterThan(0);
    expect(current.publication.schemaVersion).toBeGreaterThan(0);
    expect(Object.isFrozen(current.publication)).toBe(true);
    expect(
      current.publication.expenses.every((expense) => expense.termId === current.term.id),
    ).toBe(true);
    expect(
      historical.publication.expenses.every((expense) => expense.termId === historical.term.id),
    ).toBe(true);
    expect(current.publication.expenses).not.toBe(historical.publication.expenses);
    expect(current.publication).not.toHaveProperty("officerAppointments");
    for (const collection of [
      "expenses",
      "financeDocuments",
      "projects",
      "appointments",
      "meetings",
      "attendance",
      "records",
      "reports",
    ] as const) {
      expect(current.publication[collection].every((item) => item.termId === current.term.id)).toBe(
        true,
      );
      expect(
        historical.publication[collection].every((item) => item.termId === historical.term.id),
      ).toBe(true);
    }
    expect(current.publication.records.map((record) => record.id)).not.toEqual(
      historical.publication.records.map((record) => record.id),
    );
    expect(current.publication.meetings.map((meeting) => meeting.id)).not.toEqual(
      historical.publication.meetings.map((meeting) => meeting.id),
    );
  });

  it("reconciles funds and published expenses independently for each publication", async () => {
    for (const slug of [CURRENT_TERM_SLUG, HISTORICAL_TERM_SLUG]) {
      const result = await fixtureRepository.getPublicBoard(slug);
      expect(result.state).toBe("ready");
      if (result.state !== "ready") continue;
      const { funds, expenses } = result.publication;
      if (
        funds.openingCents === null ||
        funds.inflowCents === null ||
        funds.outflowCents === null ||
        funds.committedCents === null ||
        funds.availableCents === null
      ) {
        throw new Error("fixture publication should have a complete funds snapshot");
      }

      expect(funds.currency).toBe("PHP");
      expect(funds.openingCents + funds.inflowCents).toBe(
        funds.outflowCents + funds.committedCents + funds.availableCents,
      );
      expect(totalExpenseCents(expenses)).toBe(funds.outflowCents);
      expect(reconcileFunds(funds, expenses)).toBe(true);
      expect(calculatedBalanceCents(funds, expenses)).toBe(funds.availableCents);
    }
  });

  it("accepts unavailable fund categories without falsely enforcing the full equation", () => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
    const sparseFunds = {
      ...currentPublication.funds,
      openingCents: null,
      committedCents: null,
      availableCents: null,
    };
    const sparseDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0 ? { ...publication, funds: sparseFunds } : publication,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(sparseDataset)).not.toThrow();
  });

  it("accepts a fully unavailable funds ledger without enforcing the equation", () => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
    const nullLedgerFunds = {
      ...currentPublication.funds,
      openingCents: null,
      inflowCents: null,
      outflowCents: null,
      committedCents: null,
      availableCents: null,
    };
    const nullLedgerDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0 ? { ...publication, funds: nullLedgerFunds } : publication,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(nullLedgerDataset)).not.toThrow();
  });

  it("does not coerce unavailable selector inputs to zero", () => {
    const unavailableFunds: FundsSnapshot = {
      ...PUBLIC_BOARD_FIXTURE.publications[0].funds,
      openingCents: null,
    };

    expect(calculatedBalanceCents(unavailableFunds, [])).toBeUndefined();
    expect(reconcileFunds(unavailableFunds, [])).toBe(false);
  });

  it("accepts an unavailable outflow only when no published expense rows are present", () => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
    const noOutflowPublication = {
      ...currentPublication,
      funds: { ...currentPublication.funds, outflowCents: null },
      expenses: [],
      projects: currentPublication.projects.map((project) => ({ ...project, details: undefined })),
    };
    const noOutflowDataset = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0 ? noOutflowPublication : publication,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(noOutflowDataset)).not.toThrow();
  });

  it("rejects an unavailable outflow when published expense rows would be unverifiable", () => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0
          ? { ...publication, funds: { ...publication.funds, outflowCents: null } }
          : publication,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/outflow|expense/i);
    expect(currentPublication.expenses.length).toBeGreaterThan(0);
  });

  it("rejects unsafe present fund values while allowing null categories", () => {
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0
          ? {
              ...publication,
              funds: {
                ...publication.funds,
                openingCents: Number.MAX_SAFE_INTEGER + 1,
                availableCents: null,
              },
            }
          : publication,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/safe|integer|centavos/i);
  });

  it("rejects a funds snapshot whose currency is not PHP", () => {
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
        index === 0
          ? { ...publication, funds: { ...publication.funds, currency: "USD" } }
          : publication,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/currency|PHP/i);
  });

  it("rejects a negative expense amount even when the published sum is unchanged", () => {
    const publication = PUBLIC_BOARD_FIXTURE.publications[0];
    const [firstExpense, secondExpense, ...remainingExpenses] = publication.expenses;
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              expenses: [
                { ...firstExpense, amountCents: -1 },
                {
                  ...secondExpense,
                  amountCents: secondExpense.amountCents + firstExpense.amountCents + 1,
                },
                ...remainingExpenses,
              ],
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/amountCents|integer|centavos/i);
  });

  it("rejects fractional expense amounts even when the published sum is unchanged", () => {
    const publication = PUBLIC_BOARD_FIXTURE.publications[0];
    const [firstExpense, secondExpense, ...remainingExpenses] = publication.expenses;
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              expenses: [
                { ...firstExpense, amountCents: firstExpense.amountCents + 0.5 },
                { ...secondExpense, amountCents: secondExpense.amountCents - 0.5 },
                ...remainingExpenses,
              ],
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/amountCents|integer|centavos/i);
  });

  it("rejects a non-finite expense amount", () => {
    const publication = PUBLIC_BOARD_FIXTURE.publications[0];
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              expenses: candidate.expenses.map((expense, expenseIndex) =>
                expenseIndex === 0 ? { ...expense, amountCents: Number.NaN } : expense,
              ),
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/amountCents|integer|centavos/i);
    expect(publication.expenses.reduce((total, expense) => total + expense.amountCents, 0)).toBe(
      publication.funds.outflowCents,
    );
  });

  it("sums every published expense into the outflow invariant", () => {
    for (const publication of PUBLIC_BOARD_FIXTURE.publications) {
      expect(publication.expenses.every((expense) => expense.status === "Published")).toBe(true);
      if (publication.funds.outflowCents === null) {
        expect(publication.expenses).toHaveLength(0);
      } else {
        expect(
          publication.expenses.reduce((total, expense) => total + expense.amountCents, 0),
        ).toBe(publication.funds.outflowCents);
      }
    }
  });

  it.each(["Draft", "Approved"] as const)(
    "rejects a runtime-invalid %s expense status",
    (status) => {
      const invalid = {
        ...PUBLIC_BOARD_FIXTURE,
        publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
          index === 0
            ? {
                ...candidate,
                expenses: candidate.expenses.map((expense, expenseIndex) =>
                  expenseIndex === 0 ? { ...expense, status } : expense,
                ),
              }
            : candidate,
        ),
      } as unknown as PublicBoardDataset;

      expect(() => validatePublicBoardDataset(invalid)).toThrow(/status|Published/i);
    },
  );

  it("rejects cent values outside the safe integer range", () => {
    const publication = PUBLIC_BOARD_FIXTURE.publications[0];
    const unsafeOpeningCents = Number.MAX_SAFE_INTEGER + 1;
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              funds: {
                ...candidate.funds,
                openingCents: unsafeOpeningCents,
                availableCents: null,
              },
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(publication.funds.openingCents).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(() => validatePublicBoardDataset(invalid)).toThrow(/safe|integer|centavos/i);
  });
});

describe("public publication relationship validation", () => {
  it("rejects duplicate term publication revisions", () => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: [
        ...PUBLIC_BOARD_FIXTURE.publications,
        { ...currentPublication, id: "PUB-DUPLICATE-REVISION" },
      ],
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/revision|publication/i);
  });

  const publicationCollections = [
    "financeDocuments",
    "projects",
    "people",
    "appointments",
    "meetings",
    "attendance",
    "records",
    "reports",
  ] as const;

  it.each(publicationCollections)("rejects duplicate IDs in %s", (collection) => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
    const values = currentPublication[collection] as readonly { id: string }[];
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              [collection]: [values[0], ...values],
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/duplicate.*id/i);
  });

  it("rejects a duplicate expense receipt identity", () => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
    const [firstExpense, ...remainingExpenses] = currentPublication.expenses;
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              expenses: [firstExpense, { ...firstExpense }, ...remainingExpenses],
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/duplicate.*receipt/i);
  });

  it("rejects duplicate project slugs within a publication", () => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
    const [firstProject, ...remainingProjects] = currentPublication.projects;
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              projects: [
                firstProject,
                { ...firstProject, id: "PROJECT-DUPLICATE-SLUG" },
                ...remainingProjects,
              ],
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/duplicate.*slug/i);
  });

  it("rejects an appointment whose person is not published in people", () => {
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              appointments: candidate.appointments.map((appointment, appointmentIndex) =>
                appointmentIndex === 0
                  ? { ...appointment, personId: "person-missing-from-people" }
                  : appointment,
              ),
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/appointment|people|person/i);
  });

  it("rejects attendance with an unknown person or meeting", () => {
    for (const field of ["personId", "meetingId"] as const) {
      const invalid = {
        ...PUBLIC_BOARD_FIXTURE,
        publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
          index === 0
            ? {
                ...candidate,
                attendance: candidate.attendance.map((attendance, attendanceIndex) =>
                  attendanceIndex === 0
                    ? { ...attendance, [field]: `missing-${field}` }
                    : attendance,
                ),
              }
            : candidate,
        ),
      } as unknown as PublicBoardDataset;

      expect(() => validatePublicBoardDataset(invalid)).toThrow(/attendance|person|meeting/i);
    }
  });

  it("rejects attendance for a person who has no appointment", () => {
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0 ? { ...candidate, appointments: [] } : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/attendance|appointed|appointment/i);
  });

  it("rejects project details linked to an expense outside the same term", () => {
    const invalid = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              projects: candidate.projects.map((project, projectIndex) =>
                projectIndex === 0 && project.details
                  ? {
                      ...project,
                      details: { ...project.details, linkedReceipts: ["OR-NOT-IN-THIS-TERM"] },
                    }
                  : project,
              ),
            }
          : candidate,
      ),
    } as unknown as PublicBoardDataset;

    expect(() => validatePublicBoardDataset(invalid)).toThrow(/linkedReceipt|receipt|expense/i);
  });
});

describe("public board resolver edge cases", () => {
  it("does not leak current evidence for a known term without a publication", async () => {
    const repository = createTransparencyRepository({
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.filter(
        (publication) => publication.termId === PUBLIC_BOARD_FIXTURE.currentTermId,
      ),
    });

    const board = await repository.getPublicBoard(HISTORICAL_TERM_SLUG);
    expect(board.state).toBe("ready");
    if (board.state !== "ready") return;
    expect(board.term.slug).toBe(CURRENT_TERM_SLUG);
    expect(board.requestedTermFound).toBe(false);
    expect(board.terms.map((term) => term.slug)).toEqual([CURRENT_TERM_SLUG]);

    const story = await repository.getProjectStory("project-basa", HISTORICAL_TERM_SLUG);
    expect(story?.state).toBe("unavailable-for-term");
    if (!story || story.state !== "unavailable-for-term") return;
    expect(story.term.slug).toBe(HISTORICAL_TERM_SLUG);
    expect(story.terms.map((term) => term.slug)).toEqual([CURRENT_TERM_SLUG]);
    expect(story.project.slug).toBe("project-basa");
    expect(story).not.toHaveProperty("publicationId");
  });

  it("returns only published terms with publication evidence", async () => {
    const repository = createTransparencyRepository({
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.filter(
        (publication) => publication.termId === PUBLIC_BOARD_FIXTURE.currentTermId,
      ),
    });

    await expect(repository.getPublishedTerms()).resolves.toEqual([
      expect.objectContaining({ slug: CURRENT_TERM_SLUG }),
    ]);
  });

  it("recursively freezes nested children of a shallow-frozen parent", () => {
    const value = Object.freeze({ nested: [{ marker: true }] });
    const frozen = freezePublicBoardValue(value);

    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.nested)).toBe(true);
    expect(Object.isFrozen(frozen.nested[0])).toBe(true);
  });
});

describe("term-aware project stories", () => {
  it("returns ready evidence only from the resolved publication", async () => {
    const story = await fixtureRepository.getProjectStory("project-basa", CURRENT_TERM_SLUG);

    expect(story?.state).toBe("ready");
    if (!story || story.state !== "ready") return;
    expect(story.councilId).toBe(COUNCIL_ID);
    expect(story.publicationId).toBe("PUB-2026-2027-01");
    expect(story.publicationRevision).toBe(1);
    expect(story.term.slug).toBe(CURRENT_TERM_SLUG);
    expect(story.project.termId).toBe(story.term.id);
    expect(story.project.details?.linkedReceipts).toEqual(["OR-2026-040"]);
  });

  it("publishes every current-term project status with a ready story when details are published", async () => {
    const board = await fixtureRepository.getPublicBoard(CURRENT_TERM_SLUG);

    expect(board.state).toBe("ready");
    if (board.state !== "ready") return;
    expect(board.publication.projects.map((project) => project.status)).toEqual(
      expect.arrayContaining(["Completed", "Ongoing", "Proposed"]),
    );
    expect(board.publication.projects.every((project) => project.termId === board.term.id)).toBe(
      true,
    );
    for (const status of ["Completed", "Ongoing", "Proposed"] as const) {
      const project = board.publication.projects.find((candidate) => candidate.status === status);
      expect(project, `${status} project should be published`).toMatchObject({
        published: true,
        details: expect.any(Object),
      });
      if (!project) continue;
      await expect(
        fixtureRepository.getProjectStory(project.slug, CURRENT_TERM_SLUG),
      ).resolves.toMatchObject({ state: "ready", project: { status } });
    }
  });

  it.each(["Ongoing", "Proposed"] as const)(
    "uses published details rather than status to resolve a %s story",
    async (status) => {
      const currentPublication = PUBLIC_BOARD_FIXTURE.publications[0];
      const projectWithPreviewDetails = currentPublication.projects[0];
      const previewOnlyDataset = {
        ...PUBLIC_BOARD_FIXTURE,
        publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
          index === 0
            ? {
                ...publication,
                projects: publication.projects.map((project, projectIndex) =>
                  projectIndex === 0
                    ? {
                        ...project,
                        status,
                        published: true,
                        details: projectWithPreviewDetails.details,
                      }
                    : project,
                ),
              }
            : publication,
        ),
      } as unknown as PublicBoardDataset;

      await expect(
        createTransparencyRepository(previewOnlyDataset).getProjectStory(
          projectWithPreviewDetails.slug,
          CURRENT_TERM_SLUG,
        ),
      ).resolves.toMatchObject({ state: "ready", project: { status } });
    },
  );

  it("requires published project details before returning a ready story", async () => {
    const currentPublication = PUBLIC_BOARD_FIXTURE.publications.find(
      (publication) => publication.termId === PUBLIC_BOARD_FIXTURE.currentTermId,
    );
    if (!currentPublication) throw new Error("fixture current publication missing");
    const withoutDetails = {
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.map((publication) =>
        publication.id === currentPublication.id
          ? {
              ...publication,
              projects: [
                ...publication.projects,
                {
                  ...publication.projects[0],
                  id: "PROJ-NO-DETAILS",
                  slug: "project-without-details",
                  name: "Project Without Details",
                  title: "Project Without Details",
                  published: true,
                  details: undefined,
                },
              ],
            }
          : publication,
      ),
    } as PublicBoardDataset;

    await expect(
      createTransparencyRepository(withoutDetails).getProjectStory(
        "project-without-details",
        CURRENT_TERM_SLUG,
      ),
    ).resolves.toMatchObject({ state: "unavailable-for-term" });
  });

  it("falls back to current when a requested term has no publication", async () => {
    const currentOnly = createTransparencyRepository({
      ...PUBLIC_BOARD_FIXTURE,
      publications: PUBLIC_BOARD_FIXTURE.publications.filter(
        (publication) => publication.termId === PUBLIC_BOARD_FIXTURE.currentTermId,
      ),
    });
    const result = await currentOnly.getPublicBoard(HISTORICAL_TERM_SLUG);

    expect(result.state).toBe("ready");
    if (result.state !== "ready") return;
    expect(result.term.slug).toBe(CURRENT_TERM_SLUG);
    expect(result.requestedTermSlug).toBe(HISTORICAL_TERM_SLUG);
    expect(result.requestedTermFound).toBe(false);
  });

  it("keeps funds explicitly term-owned at the public boundary", () => {
    const funds: FundsSnapshot = PUBLIC_BOARD_FIXTURE.publications[0].funds;
    expect(funds.termId).toBe(PUBLIC_BOARD_FIXTURE.publications[0].termId);
  });

  it("returns durable identity without evidence when a project is unavailable for a term", async () => {
    const story = await fixtureRepository.getProjectStory("project-basa", HISTORICAL_TERM_SLUG);

    expect(story?.state).toBe("unavailable-for-term");
    if (!story || story.state !== "unavailable-for-term") return;
    expect(story.term.slug).toBe(HISTORICAL_TERM_SLUG);
    expect(story.project.slug).toBe("project-basa");
    expect(story.project.title).toContain("Project Basa");
    expect(story.project).not.toHaveProperty("name");
    expect(story).not.toHaveProperty("publication");
    expect(story).not.toHaveProperty("evidence");
  });

  it("returns undefined for an unknown project slug", async () => {
    await expect(
      fixtureRepository.getProjectStory("not-a-project", CURRENT_TERM_SLUG),
    ).resolves.toBe(undefined);
    expect(resolveProjectStory(PUBLIC_BOARD_FIXTURE, "not-a-project")).toBeUndefined();
  });
});

describe("public filter dropdown data contracts (M1b-C)", () => {
  it("gives every public term a unique slug for the semester selector value", () => {
    const slugs = PUBLIC_TERMS.map((term) => term.slug);
    expect(slugs.length).toBeGreaterThan(0);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) {
      expect(slug).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it("links every publication to a known term so filters never dangle", () => {
    const termIds = new Set(PUBLIC_TERMS.map((term) => term.id));
    expect(PUBLIC_BOARD_FIXTURE.publications.length).toBeGreaterThan(0);
    for (const publication of PUBLIC_BOARD_FIXTURE.publications) {
      expect(termIds.has(publication.termId)).toBe(true);
    }
  });
});
