import "server-only";
import {
  publicSandboxOfficers,
  SandboxAdminStore,
  sandboxFixtureRowDeleted,
  sandboxProjectDocumentLinkDeleted,
} from "@/server/admin/sandbox-store";
import { portraitUrl } from "@/server/admin/officer-portraits";
import { canUsePublicFixtures } from "@/lib/supabase/env";
import { listAdminAccounts } from "@/server/admin/admin-accounts";
import { PUBLIC_BOARD_FIXTURE, fixturePublicBoardRepository } from "./public-board-fixture";
import {
  NO_PUBLIC_SITE_ACTIVITY,
  PUBLIC_SITE_ACTIVITY_FIXTURE,
  type PublicSiteActivity,
} from "./site-activity";
import { manilaTodayISO, pickCurrentTerm, termSlug } from "./terms";
import { projectWithPublicSections, withProjectReceiptSpend } from "./project-public-details";
import { readProjectReceipts } from "./project-receipts";
import { resolveProjectCardMetaPublic, resolveProjectDetailsPublic } from "./public-board";
import { publicAvailableCents } from "./public-funds";
import type {
  AcademicTerm,
  PublicBoardRepository,
  PublicBoardResult,
  PublicEventBoardResult,
  PublicEventResult,
  TermPublication,
} from "./public-board";

/**
 * Sandbox entity types whose edits change what the public site shows. The
 * sandbox vocabulary differs from the live audit log (singular names), and
 * the reading of a public board never includes the private message, admin
 * settings or email settings flows.
 */
const PUBLIC_SANDBOX_AUDIT_TYPES: readonly string[] = [
  "project",
  "expense",
  "official_record",
  "officer",
  "event",
  "meeting",
  "meeting_attendance",
  "site_settings",
  "term_funds",
];

/** Development preview only: locally managed terms never reach a hosted site. */
const enabled = () => process.env.NODE_ENV === "development" && canUsePublicFixtures();
// Public development reads may show the existing sandbox state without
// enabling administrator authentication or mutations in that environment.
const publicSandboxStore = new SandboxAdminStore();

async function siteActivity(): Promise<PublicSiteActivity> {
  try {
    const audit = await publicSandboxStore.listAudit(64);
    const newestPublic = audit.find((entry) =>
      PUBLIC_SANDBOX_AUDIT_TYPES.includes(entry.entityType),
    );
    let lastAccessAt: string | null = null;
    for (const account of await listAdminAccounts()) {
      if (
        typeof account.lastSignInAt === "string" &&
        (lastAccessAt === null || account.lastSignInAt > lastAccessAt)
      )
        lastAccessAt = account.lastSignInAt;
    }
    return {
      lastEditAt: newestPublic?.occurredAt ?? PUBLIC_SITE_ACTIVITY_FIXTURE.lastEditAt,
      lastAccessAt: lastAccessAt ?? PUBLIC_SITE_ACTIVITY_FIXTURE.lastAccessAt,
    };
  } catch {
    return { ...NO_PUBLIC_SITE_ACTIVITY };
  }
}
async function terms(): Promise<AcademicTerm[]> {
  const rows = await publicSandboxStore.listTerms();
  const current = pickCurrentTerm(rows, manilaTodayISO());
  return rows
    .filter(
      (t) =>
        t.publicationStatus === "published" || (t.publicationStatus === undefined && t.isPublished),
    )
    .map((t) => ({
      id: t.id,
      councilId: "fte-ssc",
      slug: termSlug(t.academicYear, t.semester),
      academicYear: t.academicYear,
      name: t.semester,
      startsOn: t.startsOn,
      endsOn: t.endsOn,
      publicationStatus: "published",
      isCurrent: t.id === current?.id,
    }));
}
async function board(slug?: string): Promise<PublicBoardResult> {
  const available = await terms();
  const requested = available.find((t) => t.slug === slug);
  const term = requested ?? available.find((t) => t.isCurrent);
  if (!term)
    return {
      state: "no-current-publication",
      councilId: "fte-ssc",
      terms: available,
      ...(slug ? { requestedTermSlug: slug } : {}),
    };
  const details = await publicSandboxStore.getPublicFunds(term.id);
  const expenses = publicSandboxStore.listPublishedExpensesForPublic(term.id);
  const outflowCents =
    details.spentOverrideCents ??
    expenses.reduce((total, expense) => total + expense.amountCents, 0);
  const funds = {
    termId: term.id,
    currency: "PHP",
    openingCents: details.openingCents,
    inflowCents: details.inflowCents,
    outflowCents,
    committedCents: details.committedCents,
    availableCents: publicAvailableCents(
      details.openingCents,
      details.inflowCents,
      outflowCents,
      details.committedCents,
    ),
    ...(details.spentOverrideCents !== null && details.spentNote !== null
      ? { spentOverrideCents: details.spentOverrideCents, spentNote: details.spentNote }
      : {}),
  } satisfies TermPublication["funds"];
  const publication =
    PUBLIC_BOARD_FIXTURE.publications.find((p) => p.termId === term.id) ??
    ({
      id: "SANDBOX-" + term.id,
      councilId: "fte-ssc",
      termId: term.id,
      revision: 1,
      schemaVersion: 1,
      publishedAt: term.startsOn + "T00:00:00Z",
      funds,
      expenses: [],
      financeDocuments: [],
      projects: [],
      events: [],
      people: [],
      appointments: [],
      meetings: [],
      attendance: [],
      records: [],
      reports: [],
    } satisfies TermPublication);
  const projects = publication.projects
    .filter((project) => !sandboxFixtureRowDeleted(term.id, "project", project.id))
    .map((project) => {
      if (!project.details) return projectWithPublicSections(project);
      const documents = project.details.documents.filter(
        ({ id, filePath }) =>
          !sandboxFixtureRowDeleted(term.id, "expense", id) &&
          !sandboxProjectDocumentLinkDeleted(term.id, id, filePath),
      );
      return projectWithPublicSections({ ...project, details: { ...project.details, documents } });
    });
  if (term.isCurrent) {
    const [stored, expenses] = await Promise.all([
      publicSandboxStore.listProjects(),
      publicSandboxStore.listExpenses(true),
    ]);
    const amounts = new Map([
      ...publication.expenses.map(({ receipt, amountCents }) => [receipt, amountCents] as const),
      ...expenses
        .filter(({ status }) => status === "Published")
        .map(({ receipt, amountCents }) => [receipt, amountCents] as const),
    ]);
    const fixtureIndexes = new Map(projects.map(({ id }, index) => [id, index]));
    for (const project of stored) {
      const index = fixtureIndexes.get(project.id);
      if (index !== undefined) {
        const fixture = projects[index]!;
        const detailsPublic = resolveProjectDetailsPublic(
          fixture.status,
          project.detailsPublic ?? fixture.detailsPublic,
        );
        const cardMetaPublic = resolveProjectCardMetaPublic(
          project.cardMetaPublic ?? fixture.cardMetaPublic,
        );
        if (!project.details || !fixture.details) {
          projects[index] = { ...fixture, detailsPublic, cardMetaPublic };
          continue;
        }
        const details = withProjectReceiptSpend(
          {
            ...fixture.details,
            linkedReceipts: readProjectReceipts(project.details),
            budgetSpentCents: project.details.budgetSpentCents,
            publicSections: project.details.publicSections,
          },
          amounts,
        );
        projects[index] = projectWithPublicSections({
          ...fixture,
          detailsPublic,
          cardMetaPublic,
          details,
        });
      } else if (project.published) {
        const details = project.details && withProjectReceiptSpend(project.details, amounts);
        projects.push(
          projectWithPublicSections({
            id: project.id,
            slug: project.slug,
            name: project.name,
            title: project.name,
            status: project.status,
            published: true,
            summary: project.summary,
            termId: term.id,
            detailsPublic: resolveProjectDetailsPublic(project.status, project.detailsPublic),
            cardMetaPublic: resolveProjectCardMetaPublic(project.cardMetaPublic),
            ...(details ? { details } : {}),
          }),
        );
      }
    }
  }
  const officers = publicSandboxOfficers(term.id);
  return {
    state: "ready",
    councilId: "fte-ssc",
    terms: available,
    term,
    publication: {
      ...publication,
      funds,
      expenses,
      projects,
      financeDocuments: publication.financeDocuments.filter(
        ({ id }) => !sandboxFixtureRowDeleted(term.id, "finances", id),
      ),
      records: publication.records.filter(
        (record) => !sandboxFixtureRowDeleted(term.id, "record", record.id),
      ),
      reports: publication.reports.filter(
        ({ id }) => !sandboxFixtureRowDeleted(term.id, "records", id),
      ),
      people:
        officers?.map((officer) => ({
          id: officer.id,
          name: officer.name,
          email: officer.email ?? "",
          officeHours: officer.officeHours,
          portraitPath: portraitUrl(officer.portraitPath, officer.id, true),
        })) ?? publication.people,
      appointments:
        officers?.map((officer) => ({
          id: `${term.id}-${officer.id}`,
          termId: term.id,
          personId: officer.id,
          position: officer.position,
          committee: officer.committee,
          sortOrder: officer.sortOrder ?? 0,
        })) ?? publication.appointments,
      events: await publicSandboxStore.listPublicEvents(term.id),
    },
    requestedTermFound: slug === undefined || !!requested,
    ...(slug ? { requestedTermSlug: slug } : {}),
  };
}
async function eventBoard(slug?: string): Promise<PublicEventBoardResult> {
  const available = await terms();
  const requested = available.find((t) => t.slug === slug);
  const term = requested ?? available.find((t) => t.isCurrent);
  const selection = slug === undefined ? {} : { requestedTermSlug: slug };
  if (!term)
    return {
      state: "no-current-publication",
      councilId: "fte-ssc",
      terms: available,
      ...selection,
    };
  return {
    state: "ready",
    councilId: "fte-ssc",
    terms: available,
    term,
    publication: {
      events: await publicSandboxStore.listPublicEvents(term.id),
    },
    requestedTermFound: slug === undefined || !!requested,
    ...selection,
  };
}
async function eventDetail(eventSlug: string, slug?: string): Promise<PublicEventResult> {
  const result = await eventBoard(slug);
  if (result.state !== "ready") return result;
  const event = result.publication.events.find(
    (candidate) => candidate.slug === eventSlug && candidate.published !== false,
  );
  return {
    ...result,
    ...(event ? { event } : {}),
  };
}
export const sandboxPublicBoardRepository: PublicBoardRepository = {
  getPublishedTerms: () => (enabled() ? terms() : fixturePublicBoardRepository.getPublishedTerms()),
  getCurrentPublishedTerm: async () =>
    enabled()
      ? (await terms()).find((t) => t.isCurrent)
      : fixturePublicBoardRepository.getCurrentPublishedTerm(),
  getPublicBoard: (slug) =>
    enabled() ? board(slug) : fixturePublicBoardRepository.getPublicBoard(slug),
  getPublicEvents: (slug) =>
    enabled() ? eventBoard(slug) : fixturePublicBoardRepository.getPublicEvents(slug),
  getPublicEvent: (eventSlug, slug) =>
    enabled()
      ? eventDetail(eventSlug, slug)
      : fixturePublicBoardRepository.getPublicEvent(eventSlug, slug),
  getPublicSiteActivity: () =>
    Promise.resolve(
      enabled()
        ? siteActivity()
        : ({ ...PUBLIC_SITE_ACTIVITY_FIXTURE } satisfies PublicSiteActivity),
    ),
  getProjectStory: async (project, slug) => {
    if (!enabled()) return fixturePublicBoardRepository.getProjectStory(project, slug);
    const result = await board(slug);
    if (result.state !== "ready") return undefined;
    const publicProject = result.publication.projects.find(
      (candidate) => candidate.slug === project,
    );
    if (publicProject?.details) {
      return {
        state: "ready",
        councilId: result.councilId,
        term: result.term,
        terms: result.terms,
        publicationId: result.publication.id,
        publicationRevision: result.publication.revision,
        project: publicProject,
      };
    }
    if (!publicProject) return undefined;
    const original = PUBLIC_BOARD_FIXTURE.terms.find((t) => t.id === result.term.id);
    const story =
      original && (await fixturePublicBoardRepository.getProjectStory(project, original.slug));
    return story && { ...story, term: result.term, terms: result.terms };
  },
};
