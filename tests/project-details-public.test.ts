import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultProjectDetailsPublic,
  resolveProjectDetailsPublic,
  validateProjectDetailsPublicInput,
  validatePublicBoardDataset,
  type ProjectDetailsPublicUpdate,
} from "../src/domain/public-board";
import {
  DURABLE_PROJECT_IDENTITIES,
  fixturePublicBoardRepository,
  PUBLIC_BOARD_FIXTURE,
} from "../src/domain/public-board-fixture";
import {
  generateMetadata,
  generateStaticParams,
} from "../app/(site)/(public-details)/projects/[slug]/page";

describe("project detail visibility default rule", () => {
  it.each([
    ["Completed", true],
    ["Ongoing", false],
    ["Proposed", false],
  ] as const)("defaults %s to detailsPublic=%s", (status, expected) => {
    expect(defaultProjectDetailsPublic(status)).toBe(expected);
  });

  it.each([
    ["Completed", null, true],
    ["Completed", undefined, true],
    ["Completed", true, true],
    ["Completed", false, false],
    ["Ongoing", null, false],
    ["Ongoing", undefined, false],
    ["Ongoing", true, true],
    ["Ongoing", false, false],
    ["Proposed", null, false],
    ["Proposed", undefined, false],
    ["Proposed", true, true],
    ["Proposed", false, false],
  ] as const)("resolves %s with raw %s to %s", (status, raw, expected) => {
    expect(resolveProjectDetailsPublic(status, raw)).toBe(expected);
  });

  it("treats non-boolean junk as unset", () => {
    expect(resolveProjectDetailsPublic("Ongoing", "yes")).toBe(false);
    expect(resolveProjectDetailsPublic("Completed", 1)).toBe(true);
    expect(resolveProjectDetailsPublic("Proposed", {})).toBe(false);
  });
});

describe("supabase project row parsing", () => {
  const repositorySource = readFileSync(
    join(__dirname, "../src/domain/supabase-board-repository.ts"),
    "utf8",
  );

  it("maps details_public through the status default without rewriting history", () => {
    expect(repositorySource).toContain("details_public");
    expect(repositorySource).toContain("parseSupabaseProjectDetailsPublic");
    expect(repositorySource).toContain("resolveProjectDetailsPublic(");
    expect(repositorySource).toContain("row.details_public");
    expect(repositorySource).not.toContain("UPDATE");
  });

  it("round-trips the admin write as a details_public payload", () => {
    expect(repositorySource).toContain("supabaseProjectDetailsPublicUpdate");
    expect(repositorySource).toContain("details_public: update.detailsPublic");
  });

  it("resolves through the same default the repository delegates to", () => {
    expect(resolveProjectDetailsPublic("Completed", null)).toBe(true);
    expect(resolveProjectDetailsPublic("Ongoing", null)).toBe(false);
    expect(resolveProjectDetailsPublic("Proposed", true)).toBe(true);
    expect(resolveProjectDetailsPublic("Completed", false)).toBe(false);
    expect(resolveProjectDetailsPublic("Ongoing", undefined)).toBe(false);
  });
});

describe("admin detail visibility validation", () => {
  it("accepts a boolean toggle keyed by id or slug", () => {
    expect(
      validateProjectDetailsPublicInput({ id: "PROJ-2026-001", detailsPublic: false }),
    ).toEqual({
      ok: true,
      value: { id: "PROJ-2026-001", detailsPublic: false } satisfies ProjectDetailsPublicUpdate,
    });
    expect(
      validateProjectDetailsPublicInput({ slug: "project-basa", detailsPublic: true }),
    ).toEqual({
      ok: true,
      value: { slug: "project-basa", detailsPublic: true } satisfies ProjectDetailsPublicUpdate,
    });
  });

  it("rejects missing keys, double keys, bad slugs, and non-boolean toggles", () => {
    expect(validateProjectDetailsPublicInput({ detailsPublic: true }).ok).toBe(false);
    expect(validateProjectDetailsPublicInput({ id: "x", slug: "y", detailsPublic: true }).ok).toBe(
      false,
    );
    expect(validateProjectDetailsPublicInput({ slug: "Not A Slug!", detailsPublic: true }).ok).toBe(
      false,
    );
    expect(validateProjectDetailsPublicInput({ slug: "project-basa" }).ok).toBe(false);
    expect(
      validateProjectDetailsPublicInput({ slug: "project-basa", detailsPublic: "yes" }).ok,
    ).toBe(false);
    expect(validateProjectDetailsPublicInput(null).ok).toBe(false);
    expect(validateProjectDetailsPublicInput([]).ok).toBe(false);
  });
});

describe("public detail route guard", () => {
  it("exposes detailsPublic on every public project", async () => {
    const board = await fixturePublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("fixture board missing");
    for (const project of board.publication.projects) {
      expect(typeof project.detailsPublic).toBe("boolean");
    }
  });

  it("marks ongoing and proposed fixture projects hidden, completed public", async () => {
    const hidden = await fixturePublicBoardRepository.getProjectStory(
      "teaching-laboratory-revitalization",
    );
    expect(hidden?.state).toBe("ready");
    if (hidden?.state === "ready") expect(hidden.project.detailsPublic).toBe(false);

    const proposed = await fixturePublicBoardRepository.getProjectStory("peer-mentoring-hub");
    expect(proposed?.state).toBe("ready");
    if (proposed?.state === "ready") expect(proposed.project.detailsPublic).toBe(false);

    const completed = await fixturePublicBoardRepository.getProjectStory("project-basa");
    expect(completed?.state).toBe("ready");
    if (completed?.state === "ready") expect(completed.project.detailsPublic).toBe(true);
  });

  it("carries detailsPublic on durable identities", () => {
    const validated = validatePublicBoardDataset(PUBLIC_BOARD_FIXTURE);
    for (const identity of validated.projectIdentities) {
      expect(typeof identity.detailsPublic).toBe("boolean");
    }
    expect(
      DURABLE_PROJECT_IDENTITIES.find(
        (identity) => identity.slug === "teaching-laboratory-revitalization",
      )?.detailsPublic,
    ).toBe(false);
  });

  it("excludes hidden slugs from static params", async () => {
    const slugs = new Set((await generateStaticParams()).map((entry) => entry.slug));
    expect(slugs.has("project-basa")).toBe(true);
    expect(slugs.has("teaching-laboratory-revitalization")).toBe(false);
    expect(slugs.has("peer-mentoring-hub")).toBe(false);
  });

  it("marks hidden slugs noindex", async () => {
    const hidden = await generateMetadata({
      params: Promise.resolve({ slug: "teaching-laboratory-revitalization" }),
    });
    expect(hidden.robots).toMatchObject({ index: false });
    const visible = await generateMetadata({
      params: Promise.resolve({ slug: "project-basa" }),
    });
    expect(visible.robots).toBeUndefined();
  });
});

describe("admin projects api and migration", () => {
  const routeSource = readFileSync(join(__dirname, "../app/api/admin/projects/route.ts"), "utf8");
  const migrationSource = readFileSync(
    join(__dirname, "../supabase/migrations/20260927000002_project_details_public.sql"),
    "utf8",
  );

  it("keeps the same auth, origin, and throttle gates as the settings writer", () => {
    expect(routeSource).toContain("hasAdminSession");
    expect(routeSource).toContain("allowedRequestOrigin");
    expect(routeSource).toContain("consumeWriteAttempt");
    expect(routeSource).toContain("validateProjectVisibilityInput");
  });

  it("persists project visibility through the service role", () => {
    expect(routeSource).toContain("details_public");
    expect(routeSource).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(routeSource).toContain("Prefer");
  });

  it("adds a nullable details_public column with a status-default comment", () => {
    expect(migrationSource).toContain("add column if not exists details_public boolean");
    expect(migrationSource).toContain("Completed");
    expect(migrationSource).toContain("comment on column public.projects.details_public");
    expect(migrationSource).not.toMatch(/not null|default (true|false)/);
    expect(migrationSource).not.toContain("update public.projects");
  });
});
