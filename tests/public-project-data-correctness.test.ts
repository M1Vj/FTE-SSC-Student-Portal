import { readFileSync } from "node:fs";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/public/cache", () => ({
  cachePublicRead: (_key: string, _tags: string[], read: (...args: unknown[]) => unknown) => read,
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: (access: "anon" | "service-role" = "anon") => ({
    env: { url: "http://127.0.0.1:54321", anonKey: "local-test-only" },
    rest: async (path: string) => {
      const table = path.split("?")[0];
      expect(table).not.toBe("projects");
      if (table === "academic_terms") {
        expect(access).toBe("anon");
        return [liveTerm];
      }
      if (table === "rpc/public_project_details") {
        expect(access).toBe("service-role");
        return [{ ...liveProject, details: storedDetails }];
      }
      if (table === "expenses") {
        expect(access).toBe("service-role");
        return storedExpenses;
      }
      if (table === "rpc/public_funds_snapshot") {
        expect(access).toBe("service-role");
        return [
          {
            term_id: liveTerm.id,
            opening_cents: null,
            inflow_cents: null,
            committed_cents: null,
            spent_override_cents: null,
            spent_note: null,
            published_spent_cents: storedExpenses.reduce(
              (sum, row) => sum + Number(row.amount_cents),
              0,
            ),
          },
        ];
      }
      expect(access).toBe("anon");
      return [];
    },
  }),
}));
import { livePublicBoardRepository } from "@/domain/live-public-board";
import { PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import {
  resolvePublicBoard,
  resolveProjectStory,
  type PublicBoardDataset,
} from "@/domain/public-board";
import { publicProject } from "@/domain/amount-masking";
import { ProjectDetails } from "@/components/public/project-details";
import { ProjectStoryRail } from "@/components/public/project-story-rail";
import { visibleProjectStorySections } from "@/components/public/project-story-sections";
import { SamplePreviewProvider } from "@/components/ui/sample-preview";

const sourceProject = PUBLIC_BOARD_FIXTURE.publications[0].projects[0];
const legacy = sourceProject.details!;
const liveTerm = {
  id: "test-term",
  council_id: "fte-ssc",
  slug: "test-term",
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2026-08-01",
  ends_on: "2026-12-31",
  publication_status: "published",
  is_current: true,
  opening_cents: 0,
};
const liveProject = {
  id: sourceProject.id,
  slug: sourceProject.slug,
  name: sourceProject.name,
  status: "Completed",
  published: true,
  summary: "Public summary",
  details_public: true,
};
let storedDetails: unknown = legacy;
let storedExpenses: Record<string, unknown>[] = [];
afterEach(() => {
  storedDetails = legacy;
  storedExpenses = [];
  vi.unstubAllGlobals();
});
async function liveStory(details: unknown) {
  storedDetails = details;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json([])),
  );
  return livePublicBoardRepository.getProjectStory(sourceProject.slug);
}
function fixtureWith(details: typeof legacy): PublicBoardDataset {
  return {
    ...PUBLIC_BOARD_FIXTURE,
    publications: PUBLIC_BOARD_FIXTURE.publications.map((publication, index) =>
      index
        ? publication
        : {
            ...publication,
            projects: publication.projects.map((project, projectIndex) =>
              projectIndex ? project : { ...project, details },
            ),
          },
    ),
  };
}

describe("public project editor compatibility", () => {
  it("keeps editor-saved numeric SDGs public", async () => {
    const story = await liveStory({
      ...legacy,
      sdgs: [4, 9],
      milestones: [],
      publicSections: { overview: true, results: true, evidence: true, documents: true },
    });
    expect(story?.state).toBe("ready");
    if (story?.state !== "ready") throw new Error("Expected ready story");
    expect(story.project.details?.sdgs).toBe(
      "SDG 4 · Quality Education · SDG 9 · Industry, Innovation and Infrastructure",
    );
  });
  it("normalizes a published legacy receipt while preserving other public project details", async () => {
    const { linkedReceipt, ...details } = legacy;
    storedExpenses = [
      {
        receipt: linkedReceipt,
        amount_cents: 4_200,
        description: "Project expense",
        category: "Student support",
        transacted_on: "2026-09-01",
        posted_on: "2026-09-02",
      },
    ];
    const story = await liveStory(legacy);
    expect(story?.state).toBe("ready");
    if (story?.state === "ready") {
      expect(story.project.details).toEqual({
        ...details,
        linkedReceipts: [linkedReceipt],
        budgetSpentCents: 4_200,
      });
    }
  });
  it("hides a legacy receipt and its stored spend when the receipt is not published", async () => {
    const story = await liveStory(legacy);
    expect(story?.state).toBe("ready");
    if (story?.state === "ready") {
      expect(story.project.details?.linkedReceipts).toEqual([]);
      expect(story.project.details?.budgetSpentCents).toBe(0);
      expect(story.project.details).not.toHaveProperty("linkedReceipt");
    }
  });
  it("accepts minimal admin-created details with empty optional fields", async () => {
    const story = await liveStory({ description: "New project", sdgs: [4] });
    expect(story?.state).toBe("ready");
    if (story?.state !== "ready") throw new Error("Expected ready story");
    expect(story.project.details).toMatchObject({
      description: "New project",
      owner: "",
      currentStatus: "",
      timeline: "",
      linkedReceipts: [],
      objectives: [],
      photos: [],
      documents: [],
      accomplishment: [],
      budgetPlannedCents: 0,
      budgetSpentCents: 0,
    });
  });
  it("uses the current ledger to sum all linked receipts for a live project", async () => {
    const linkedReceipts = ["OR-2026-901", "OR-2026-902", "OR-2026-903"];
    storedExpenses = [100, 250, 425].map((amount_cents, index) => ({
      receipt: linkedReceipts[index],
      amount_cents,
      description: "Project expense",
      category: "Student support",
      transacted_on: "2026-09-01",
      posted_on: "2026-09-02",
    }));
    const story = await liveStory({ ...legacy, linkedReceipts, budgetSpentCents: 100 });
    expect(story).toMatchObject({
      state: "ready",
      project: { details: { linkedReceipts, budgetSpentCents: 775 } },
    });
  });
  it.each([
    { ...legacy, budgetPlannedCents: -5 },
    { ...legacy, photos: [42] },
    { ...legacy, sdgs: [18] },
    { ...legacy, sdgs: null },
    { ...legacy, documents: null },
    { ...legacy, accomplishment: null },
  ])("rejects malformed details %j", async (details) => {
    expect((await liveStory(details))?.state).toBe("unavailable-for-term");
  });
});

describe("server-side public project sections", () => {
  const flags = { overview: false, results: true, evidence: false, documents: false };
  it("removes hidden content from the live board and story DTOs", async () => {
    const story = await liveStory({ ...legacy, publicSections: flags });
    expect(story?.state).toBe("ready");
    if (story?.state !== "ready") throw new Error("Expected ready story");
    const board = await livePublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("Expected ready board");
    for (const project of [story.project, board.publication.projects[0]]) {
      expect(project.summary).toBe("Public summary");
      expect(project?.details).toMatchObject({
        description: "",
        objectives: [],
        photos: [],
        documents: [],
      });
      expect(project?.details?.accomplishment).toEqual(legacy.accomplishment);
    }
  });
  it("removes hidden fixture content and its chapters and mobile links", () => {
    const dataset = fixtureWith({ ...legacy, publicSections: flags });
    const story = resolveProjectStory(dataset, sourceProject.slug);
    const board = resolvePublicBoard(dataset);
    expect(story?.state).toBe("ready");
    if (story?.state !== "ready" || board.state !== "ready")
      throw new Error("Expected ready fixture");
    expect(board.publication.projects[0].details).toMatchObject({
      description: "",
      objectives: [],
      photos: [],
      documents: [],
    });
    expect(board.publication.projects[0].summary).not.toBe("");
    const markup = renderToStaticMarkup(
      createElement(ProjectDetails, { project: publicProject(story.project) }),
    );
    for (const chapter of ["challenge", "objectives", "evidence"])
      expect(markup).not.toContain(`project-${chapter}-title`);
    for (const chapter of ["implementation", "timeline", "budget", "results"])
      expect(markup).toContain(`id="project-${chapter}-title"`);
    expect(markup).toContain("Reported results");
  });
  it("keeps the Status stage but removes status notes, progress and results when results is hidden", async () => {
    const story = await liveStory({
      ...legacy,
      publicSections: { ...flags, overview: true, results: false },
    });
    if (story?.state !== "ready") throw new Error("Expected ready story");
    expect(story.project.details).toMatchObject({ currentStatus: "", accomplishment: [] });
    const markup = renderToStaticMarkup(
      createElement(ProjectDetails, { project: publicProject(story.project) }),
    );
    expect(markup).toContain('<p class="public-project-pull-line">Completed</p>');
    expect(markup).not.toContain("project-results-title");
  });
  it("keeps unredacted status notes, progress and results out of the Status chapter", () => {
    const details = {
      ...legacy,
      owner: "Owner QX-501",
      currentStatus: "Hidden note QX-417 · 63%",
      accomplishment: [{ value: "QX-88", label: "Hidden indicator QX-302" }],
      publicSections: { overview: true, results: false, evidence: true, documents: true },
    };
    const markup = renderToStaticMarkup(
      createElement(
        SamplePreviewProvider,
        null,
        createElement(ProjectDetails, { project: { ...sourceProject, details } }),
      ),
    );
    expect(markup).toContain(
      '<h2 id="project-implementation-title">Status</h2><p class="public-project-pull-line">Completed</p><div class="public-project-progress-summary"><dl class="public-project-progress-facts"><div><dt>Owner</dt><dd>Owner QX-501</dd></div></dl></div>',
    );
    for (const hidden of [
      "QX-417",
      "63%",
      "QX-88",
      "QX-302",
      "Status details are not published.",
      "Progress percentage not published.",
    ])
      expect(markup).not.toContain(hidden);
  });
  it("preserves default and all-true DTOs and markup", async () => {
    const allTrue = { overview: true, results: true, evidence: true, documents: true };
    const original = await liveStory(legacy);
    const explicit = await liveStory({ ...legacy, publicSections: allTrue });
    expect(explicit).toEqual(original);
    const markup = (project: typeof sourceProject) =>
      renderToStaticMarkup(
        createElement(SamplePreviewProvider, null, createElement(ProjectDetails, { project })),
      );
    expect(markup({ ...sourceProject, details: { ...legacy, publicSections: allTrue } })).toBe(
      markup(sourceProject),
    );
  });
});

describe("origin/main project chapter compatibility", () => {
  const baselineSections = [
    { href: "#project-challenge-title", label: "Rationale" },
    { href: "#project-objectives-title", label: "Objectives" },
    { href: "#project-implementation-title", label: "Status" },
    { href: "#project-timeline-title", label: "Timeline" },
    { href: "#project-budget-title", label: "Budget" },
    { href: "#project-results-title", label: "Results" },
    { href: "#project-evidence-title", label: "Evidence" },
  ];
  const allTrue = { overview: true, results: true, evidence: true, documents: true };
  const fixtureProjects = PUBLIC_BOARD_FIXTURE.publications.flatMap((publication) =>
    publication.projects.map((project) => ({ publication: publication.id, project })),
  );
  function render(project: ComponentProps<typeof ProjectDetails>["project"]) {
    return {
      body: renderToStaticMarkup(
        createElement(SamplePreviewProvider, null, createElement(ProjectDetails, { project })),
      ),
      rail: renderToStaticMarkup(
        createElement(ProjectStoryRail, {
          sections: visibleProjectStorySections(project.details!),
          backHref: "/projects",
        }),
      ),
    };
  }
  function expectBaseline(project: typeof sourceProject) {
    const markup = render(project);
    const resultHeading = {
      Completed: "Reported results",
      Ongoing: "Progress reported",
      Proposed: "Expected results",
    }[project.status];
    expect(
      [...markup.body.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g)].map((match) => match.slice(1)),
    ).toEqual([
      ...baselineSections.map(({ href, label }) => [
        href.slice(1),
        label === "Results" ? resultHeading : label,
      ]),
      ["project-verification-title", "Record details"],
    ]);
    expect(markup.body).toContain(
      `<nav class="public-project-mobile-sections" aria-label="Project sections">${baselineSections
        .map(({ href, label }) => `<a href="${href}">${label}</a>`)
        .join("")}</nav>`,
    );
    expect(markup.rail).toBe(
      renderToStaticMarkup(
        createElement(ProjectStoryRail, { sections: baselineSections, backHref: "/projects" }),
      ),
    );
    for (const [note, expected] of [
      ["No objectives are published for this project.", !project.details!.objectives.length],
      ["Status details are not published.", !project.details!.currentStatus.trim()],
      ["No indicators are published for this project.", !project.details!.accomplishment.length],
      [
        "No supporting files are published.",
        !project.details!.photos.length && !project.details!.documents.length,
      ],
    ] as const)
      expect(markup.body.includes(note)).toBe(expected);
    return markup;
  }

  it("keeps the 18f2c70 chapters, links and empty notes when objectives are empty", () => {
    const project = { ...sourceProject, details: { ...legacy, objectives: [] } };
    expectBaseline(project);
    expect(
      render({ ...project, details: { ...project.details, publicSections: allTrue } }),
    ).toEqual(render(project));
  });

  it("keeps the 18f2c70 empty chapters and notes when all optional content is empty", () => {
    const project = {
      ...sourceProject,
      details: {
        ...legacy,
        description: "",
        objectives: [],
        currentStatus: "",
        timeline: "",
        accomplishment: [],
        sdgs: "",
        photos: [],
        documents: [],
      },
    };
    const baseline = expectBaseline(project);
    expect(
      render({ ...project, details: { ...project.details, publicSections: allTrue } }),
    ).toEqual(baseline);
  });

  it.each(fixtureProjects)(
    "keeps the 18f2c70 chapter and navigation markup for $publication / $project.slug",
    ({ project }) => {
      const details = { ...project.details! };
      delete details.publicSections;
      const baseline = expectBaseline({ ...project, details });
      expect(render({ ...project, details: { ...details, publicSections: allTrue } })).toEqual(
        baseline,
      );
    },
  );

  it.each(
    Array.from({ length: 16 }, (_, bits) => ({
      overview: Boolean(bits & 1),
      results: Boolean(bits & 2),
      evidence: Boolean(bits & 4),
      documents: Boolean(bits & 8),
    })),
  )("uses only the switches for chapter and navigation visibility: %j", (publicSections) => {
    const project = publicProject({
      ...sourceProject,
      details: { ...legacy, publicSections },
    });
    const markup = render(project);
    const visible = [
      publicSections.overview,
      publicSections.overview,
      true,
      true,
      true,
      publicSections.results,
      publicSections.evidence || publicSections.documents,
    ];
    baselineSections.forEach(({ href }, index) => {
      expect(markup.body.includes(`id="${href.slice(1)}"`)).toBe(visible[index]);
      expect(markup.body.includes(`href="${href}"`)).toBe(visible[index]);
      expect(markup.rail.includes(`href="${href}"`)).toBe(visible[index]);
    });
    expect(markup.body.includes("<h3>Photos</h3>")).toBe(publicSections.evidence);
    expect(markup.body.includes("<h3>Documents</h3>")).toBe(publicSections.documents);
  });

  it("keeps desktop rail and mobile chapter links wired to Status when Results is hidden", () => {
    const project = publicProject({
      ...sourceProject,
      details: {
        ...legacy,
        publicSections: { overview: false, results: false, evidence: false, documents: false },
      },
    });
    const markup = render(project);
    expect(markup.rail).toContain('aria-label="Story chapters"');
    expect(markup.rail).toContain(
      '<a href="#project-implementation-title" data-active="true" aria-current="location">Status</a>',
    );
    expect(markup.rail).toContain('href="#project-timeline-title"');
    expect(markup.rail).toContain('href="#project-budget-title"');
    expect(markup.rail).not.toContain("#project-results-title");
    expect(markup.rail).toContain('href="/projects">Back to Projects</a>');
    expect(markup.body).toContain('<h2 id="project-implementation-title">Status</h2>');
    expect(markup.body).toContain('<a href="#project-implementation-title">Status</a>');
  });

  it("prevents .public-section-heading p from overriding .public-section-eyebrow contrast", () => {
    const css = readFileSync("styles/public-experience.css", "utf8");
    expect(css).toMatch(
      /\.public-section-eyebrow,\s*\.public-section-kicker\s*\{[^}]*color:\s*var\(--public-subtle\);/s,
    );
    expect(css).toMatch(
      /\.public-section-heading p:where\(:not\(\.public-section-eyebrow,\s*\.public-section-kicker\)\)\s*\{[^}]*color:\s*var\(--public-muted\);/s,
    );
    expect(css).not.toMatch(/\.public-section-heading p\s*\{/);
  });
});
