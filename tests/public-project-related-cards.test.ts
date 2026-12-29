import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    prefetch: () => undefined,
    push: () => undefined,
  }),
}));

import { ProjectDetails, relatedProjectCoverSrc } from "@/components/public/project-details";

const root = process.cwd();
const read = (filePath: string) => readFileSync(resolve(root, filePath), "utf8");

const projectDetailsSource = read("src/components/public/project-details.tsx");
const publicExperienceCss = read("styles/public-experience.css");
const storiesCss =
  read("src/design-system/stories-base.css") + read("src/design-system/stories.css");

const sampleDetails = {
  description: "A shared student literacy project.",
  objectives: ["Support readers"],
  owner: "Education Committee",
  budgetPlannedCents: 100_000,
  budgetSpentCents: 90_000,
  linkedReceipt: "OR-TEST-001",
  timeline: "01 Aug 2026–31 Aug 2026",
  sdgs: "SDG 4 · Quality Education",
  currentStatus: "Completed · 100%",
  accomplishment: [{ value: "2", label: "schools" }],
  photos: ["Orientation day"],
  documents: [],
};

describe("project story related project cards (Q14)", () => {
  it("uses only an explicit photo or a cover supplied by the publication", () => {
    expect(
      relatedProjectCoverSrc([
        { label: "Uploaded cover", src: "https://cdn.example.org/projects/toolkit.jpg" },
      ]),
    ).toBe("https://cdn.example.org/projects/toolkit.jpg");

    expect(relatedProjectCoverSrc(["Fixture caption only"])).toBeUndefined();
    expect(relatedProjectCoverSrc()).toBeUndefined();
    expect(relatedProjectCoverSrc([], "/images/projects/project-basa-cover.jpg")).toBe(
      "/images/projects/project-basa-cover.jpg",
    );
  });

  it("renders cover photo, overlaid status, and title inside each clickable related-project link with no standalone arrow button", () => {
    const relatedBlock = projectDetailsSource.match(
      /<section[\s\S]*?public-project-story-related[\s\S]*?<\/section>/,
    )?.[0];

    expect(relatedBlock).toBeDefined();
    expect(relatedBlock).toContain('aria-labelledby="related-projects-title"');
    expect(relatedBlock).toContain('<h2 id="related-projects-title">Related projects</h2>');
    expect(relatedBlock).toContain('className="public-project-related-list"');
    expect(relatedBlock).toContain('className="public-project-related-card"');
    expect(relatedBlock).toContain('className="public-project-related-image"');
    expect(relatedBlock).toContain('className="public-project-related-copy"');
    expect(relatedBlock).toContain('className="public-project-related-status"');
    expect(relatedBlock).toContain('className="public-project-related-title"');
    expect(relatedBlock).not.toContain("↗");
    expect(relatedBlock).not.toContain("ActionArrow");

    const markup = renderToStaticMarkup(
      createElement(ProjectDetails, {
        termSlug: "ay-2026-2027-first-semester",
        project: {
          id: "PROJ-001",
          slug: "project-basa",
          name: "Project BASA",
          status: "Completed",
          details: sampleDetails,
        },
        relatedProjects: [
          {
            id: "PROJ-002",
            slug: "learning-access-toolkit",
            name: "Learning Access Toolkit",
            status: "Completed",
            details: sampleDetails,
          },
          {
            id: "PROJ-003",
            slug: "community-teaching-clinic",
            name: "Community Teaching Clinic",
            status: "Ongoing",
            details: {
              ...sampleDetails,
              photos: [{ label: "Clinic photo", src: "https://cdn.example.org/clinic-cover.jpg" }],
            },
          },
        ],
      }),
    );

    const renderedRelated = markup.match(
      /<section[^>]*public-project-story-related[^>]*>[\s\S]*?<\/section>/,
    )?.[0];
    expect(renderedRelated).toBeDefined();
    expect(renderedRelated).toContain('<h2 id="related-projects-title">Related projects</h2>');
    expect(renderedRelated).toContain('class="public-project-related-image"');
    expect(renderedRelated).toContain('class="public-project-related-copy"');
    expect(renderedRelated).toContain(
      '<span class="public-project-related-status">Completed</span>',
    );
    expect(renderedRelated).toContain(
      '<strong class="public-project-related-title">Learning Access Toolkit</strong>',
    );
    expect(renderedRelated).not.toContain("learning-access-toolkit-cover.jpg");
    expect(renderedRelated).toContain("public-project-related-image-fallback");
    expect(renderedRelated).toContain("https://cdn.example.org/clinic-cover.jpg");
    expect(renderedRelated).not.toContain("↗");
  });

  it.each([
    ["styles/public-experience.css", publicExperienceCss],
    ["src/design-system/stories.css", storiesCss],
  ])(
    "%s enforces Q13-matched 16/10 media cards, dark scrim, fallback gradient, hover/focus, reduced-motion, and mobile stack",
    (_label, css) => {
      expect(css).toContain(".public-project-detail-section.public-project-story-related");
      expect(css).toContain("aspect-ratio: 16 / 10;");
      expect(css).toContain("min-height: 224px;");
      expect(css).toContain("border-radius: 16px;");
      expect(css).toContain(".public-project-related-image::after");
      expect(css).toContain(
        "linear-gradient(\n    180deg,\n    transparent 22%,\n    rgb(6 17 38 / 55%) 58%,\n    rgb(6 17 38 / 92%) 100%\n  )",
      );
      expect(css).toContain("linear-gradient(155deg, #132c5c 0%, #0b1936 100%)");
      expect(css).toContain(".public-project-related-copy");
      expect(css).toContain("z-index: 2;");
      expect(css).toContain("color: rgba(226, 236, 252, 0.92);");
      expect(css).toContain("color: #ffffff;");
      expect(css).toContain("transform: scale(1.03);");
      expect(css).toContain("outline: 3px solid #2768d8;");
      expect(css).toContain("outline-color: #a9c9ff;");
      expect(css).toMatch(/@media \(max-width: 700px\)\s*\{[\s\S]*?public-project-related-list/);
      expect(css).toMatch(
        /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?public-project-related-image[\s\S]*?transform:\s*none/,
      );
    },
  );
});
