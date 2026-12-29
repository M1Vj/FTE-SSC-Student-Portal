import { existsSync } from "node:fs";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AllProjects } from "@/components/public/all-projects";
import { ReferenceProjectsCarousel } from "@/components/public/reference-projects-carousel";
import { formatCurrentStatus, ProjectDetails } from "@/components/public/project-details";
import { ProjectImage } from "@/design-system/project-image";
import { projectArtwork, projectCardsWithCovers } from "@/server/public/project-artwork";
import { SamplePreviewProvider } from "@/components/ui/sample-preview";
import { publicProjectCard } from "@/domain/amount-masking";
import {
  CURRENT_PUBLICATION,
  CURRENT_TERM_SLUG,
  HISTORICAL_TERM_SLUG,
  PUBLIC_BOARD_FIXTURE,
  PUBLIC_TERMS,
  fixturePublicBoardRepository as repository,
} from "@/domain/public-board-fixture";
import ProjectDetailPage from "../app/(site)/(public-details)/projects/[slug]/page";
import ProjectsPage from "../app/(site)/(public)/projects/page";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
vi.mock("@/server/admin/document-uploads", () => ({ publicUploadedDocuments: async () => [] }));
vi.mock("@/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: async () => ({ amountMasking: "off" }),
}));
vi.mock("@/domain/supabase-board-repository", async () => ({
  publicBoardRepository: (await import("@/domain/public-board-fixture"))
    .fixturePublicBoardRepository,
}));
const fixtures = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/lib/supabase/env", () => ({
  canUsePublicFixtures: fixtures,
  getPublicDataMode: () => (fixtures() ? "sandbox" : "live"),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fixtures.mockReturnValue(true);
});

const renderStory = async (slug: string, term: string) =>
  renderToStaticMarkup(
    createElement(
      SamplePreviewProvider,
      null,
      await ProjectDetailPage({ params: Promise.resolve({ slug, term }) }),
    ),
  );

describe("project photographs belong to a publication", () => {
  it("assigns each bundled image to a single fixture and checks caption order", () => {
    const seen = new Set<string>();
    const check = (src: string) => {
      expect(seen.has(src), src).toBe(false);
      expect(existsSync(`public${src}`), src).toBe(true);
      seen.add(src);
    };
    for (const publication of PUBLIC_BOARD_FIXTURE.publications) {
      const artwork = projectArtwork(publication.termId, publication);
      for (const project of publication.projects) {
        const images = artwork(project);
        if (!images) throw Error("Missing fixture artwork");
        check(images.coverSrc);
        for (const [index, label] of (project.details?.photos ?? []).entries()) {
          const photo = images.photo(label, index);
          if (typeof photo !== "string") check(photo.src);
          expect(images.photo("Edited caption", index)).toBe("Edited caption");
        }
      }
    }
  });

  it("keeps the original covers and evidence in their own publication", async () => {
    const story = await renderStory("project-basa", CURRENT_TERM_SLUG);
    expect(story).toContain("project-basa-cover.jpg");
    expect(story).toContain("project-basa-1.jpg");
    expect(story.split("data-story-related")[1]).toContain("-cover.jpg");
    expect(renderToStaticMarkup(await ProjectsPage({}))).toContain("project-basa-cover.jpg");
    expect(await renderStory("peer-tutoring-circles", HISTORICAL_TERM_SLUG)).toContain(
      "peer-tutoring-circles-cover.jpg",
    );
  });

  it("does not assign bundled art to live rows even if every fixture identifier matches", async () => {
    fixtures.mockReturnValue(false);
    const story = await renderStory("project-basa", CURRENT_TERM_SLUG);
    expect(story).toContain("Photograph unavailable for Project Basa");
    expect(story).toContain("public-project-related-image-fallback");
    expect(story).not.toContain("-cover.jpg");
    expect(story).not.toContain("project-basa-1.jpg");
    expect(renderToStaticMarkup(await ProjectsPage({}))).not.toContain("-cover.jpg");
  });

  it("keeps a repeated slug in a different term from inheriting the original hero", async () => {
    const story = await repository.getProjectStory("peer-tutoring-circles", HISTORICAL_TERM_SLUG);
    if (story?.state !== "ready") throw Error("Missing historical project");
    vi.spyOn(repository, "getProjectStory").mockResolvedValue({
      ...story,
      project: { ...story.project, slug: "project-basa" },
    });
    const markup = await renderStory("project-basa", HISTORICAL_TERM_SLUG);
    expect(markup).not.toContain("project-basa-cover.jpg");
    expect(markup).toContain("Photograph unavailable for Peer Tutoring Circles");
    expect(markup).toContain("Tutor orientation");
  });

  it("omits related cards when a later board read returns another revision", async () => {
    const board = await repository.getPublicBoard(CURRENT_TERM_SLUG);
    if (board.state !== "ready") throw Error("Missing project board");
    vi.spyOn(repository, "getPublicBoard").mockResolvedValue({
      ...board,
      publication: { ...board.publication, revision: board.publication.revision + 1 },
    });
    const story = await renderStory("project-basa", CURRENT_TERM_SLUG);
    expect(story).toContain("project-basa-cover.jpg");
    expect(story).not.toContain("data-story-related");
  });

  it("binds only matching published cards and keeps the rail lazy", () => {
    const term = { ...PUBLIC_TERMS[0]!, isCurrent: true };
    const project = publicProjectCard(CURRENT_PUBLICATION.projects[0]!);
    const cards = [
      project,
      { ...project, id: "other" },
      { ...project, termId: "other" },
      { ...project, published: false },
      { ...project, slug: "learning-access-toolkit" },
    ];
    const projects = projectCardsWithCovers(term.id, CURRENT_PUBLICATION, cards);
    expect(projects.map((card) => card.coverSrc)).toEqual([
      "/images/projects/project-basa-cover.jpg",
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    for (const mismatch of [{ id: "other" }, { revision: 2 }, { termId: "other" }]) {
      const closed = projectCardsWithCovers(
        term.id,
        { ...CURRENT_PUBLICATION, ...mismatch },
        cards,
      );
      expect(closed.every((card) => !card.coverSrc)).toBe(true);
    }
    const markup = renderToStaticMarkup(
      createElement(ReferenceProjectsCarousel, {
        term,
        publication: { projects: projects.slice(0, 1) },
      }),
    );
    expect(markup).toMatch(/<img [^>]*loading="lazy"[^>]*project-basa-cover.jpg/);
  });

  it("never guesses images from an unbound card in the rail or index", () => {
    const term = { ...PUBLIC_TERMS[1]!, isCurrent: false };
    const projects = [publicProjectCard({ ...CURRENT_PUBLICATION.projects[0]!, termId: term.id })];
    for (const markup of [
      renderToStaticMarkup(
        createElement(ReferenceProjectsCarousel, { term, publication: { projects } }),
      ),
      renderToStaticMarkup(createElement(AllProjects, { projects, term })),
    ]) {
      expect(markup).toContain("Photograph unavailable for Project Basa");
      expect(markup).not.toContain("project-basa-cover.jpg");
      expect(markup).toContain(`?term=${term.slug}`);
    }
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
it.skipIf(!jsdomModule)("stops on a failed image and retries on a fresh visit", async () => {
  const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
  const win = new JSDOM("<div id='root'></div>", {
    url: "https://synthetic.invalid",
    pretendToBeVisual: true,
  }).window;
  vi.stubGlobal("window", win);
  vi.stubGlobal("self", win);
  vi.stubGlobal("document", win.document);
  vi.stubGlobal("HTMLElement", win.HTMLElement);
  vi.stubGlobal("MutationObserver", win.MutationObserver);
  vi.stubGlobal("fetch", () => {
    throw Error("Unexpected network request");
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  const src = "/images/projects/project-basa-cover.jpg";
  const project = CURRENT_PUBLICATION.projects[0]!;
  const related = CURRENT_PUBLICATION.projects[1]!;
  const render = (url?: string) =>
    act(async () => {
      root.render(
        createElement(
          SamplePreviewProvider,
          null,
          createElement(ProjectImage, { title: project.name, sizes: "100vw", src: url }),
          createElement(ProjectDetails, {
            project,
            relatedProjects: [
              {
                ...related,
                details: {
                  ...related.details!,
                  photos: [{ label: "Explicit cover", src: "/images/projects/explicit.jpg" }],
                },
              },
            ],
          }),
        ),
      );
    });
  try {
    await render(src);
    const relatedImage = ".public-project-related-image img";
    const hero = "img[data-project-image]";
    await act(async () => {
      for (const selector of [hero, relatedImage])
        document.querySelector(selector)!.dispatchEvent(new win.Event("error"));
    });
    expect(document.querySelector(relatedImage)).toBeNull();
    expect(document.querySelector(".public-project-related-image-fallback")).toBeTruthy();
    expect(document.querySelector(hero)).toBeNull();
    await render(undefined);
    await render(src);
    expect(document.querySelector(hero)?.getAttribute("src")).toContain("project-basa-cover.jpg");
  } finally {
    await act(async () => root.unmount());
    win.close();
  }
});

it("keeps scheduling context while removing standalone reporting metadata", () => {
  expect(
    formatCurrentStatus("Proposed · Updated on 2026-07-01 · Review scheduled for 29 Jul 2026"),
  ).toBe("Proposed · Review scheduled for 29 Jul 2026");
  expect(formatCurrentStatus("Committee review 16 May 2026 · Reported 01/04/2026")).toBe(
    "Committee review 16 May 2026",
  );
});
