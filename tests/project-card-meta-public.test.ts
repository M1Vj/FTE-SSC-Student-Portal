import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { content as projectEditorHelp } from "../src/components/admin/help/content/project-editor";
import { conciseHelp } from "../src/components/admin/help/help-tip";
import { projectCardMetaPublic } from "../src/components/public/reference-projects-carousel";
import {
  resolveProjectCardMetaPublic,
  validateProjectVisibilityInput,
  validatePublicBoardDataset,
} from "../src/domain/public-board";
import {
  DURABLE_PROJECT_IDENTITIES,
  fixturePublicBoardRepository,
  PUBLIC_BOARD_FIXTURE,
} from "../src/domain/public-board-fixture";

describe("project card metadata visibility", () => {
  it.each([
    [undefined, true],
    [null, true],
    [true, true],
    [false, false],
    ["false", true],
  ] as const)("resolves %s to %s", (raw, expected) => {
    expect(resolveProjectCardMetaPublic(raw)).toBe(expected);
  });

  it("explains that the saved card choice takes effect only when the public page is off", () => {
    const editor = readFileSync(
      join(__dirname, "../src/components/admin/projects/editor/visibility-sections.tsx"),
      "utf8",
    );
    const help = projectEditorHelp["project-editor.card-details"];

    expect(projectCardMetaPublic({ detailsPublic: true, cardMetaPublic: false })).toBe(true);
    expect(projectCardMetaPublic({ detailsPublic: false, cardMetaPublic: false })).toBe(false);
    expect(editor).toContain("This setting applies when the public page is off.");
    expect(editor).toContain("the card stays visible and can still expand");
    expect(conciseHelp["project-editor.public-page"]).toContain("the separate project page");
    expect(projectEditorHelp["project-editor.visibility"]?.publicSees).toMatch(/can still open/);
    expect(help?.publicSees).toMatch(/public page is on.*open the card details/);
    expect(help?.publicSees).toContain("Amount masking still applies.");
    expect(conciseHelp["project-editor.card-details"]).toContain(
      "turn off both Public page and this switch",
    );
  });

  it("publishes a resolved flag for every fixture project and durable identity", async () => {
    const board = await fixturePublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("fixture board missing");
    for (const project of board.publication.projects) {
      expect(project.cardMetaPublic).toBe(true);
    }
    for (const identity of DURABLE_PROJECT_IDENTITIES) {
      expect(identity.cardMetaPublic).toBe(true);
    }
    for (const identity of validatePublicBoardDataset(PUBLIC_BOARD_FIXTURE).projectIdentities) {
      expect(identity.cardMetaPublic).toBe(true);
    }
  });
});

describe("admin project visibility validation", () => {
  it("accepts either visibility flag or both, including false", () => {
    expect(validateProjectVisibilityInput({ id: "P-1", cardMetaPublic: false })).toEqual({
      ok: true,
      value: { id: "P-1", cardMetaPublic: false },
    });
    expect(
      validateProjectVisibilityInput({
        id: "P-2",
        detailsPublic: false,
        cardMetaPublic: false,
      }),
    ).toEqual({
      ok: true,
      value: { id: "P-2", detailsPublic: false, cardMetaPublic: false },
    });
  });

  it("rejects missing, non-boolean and unknown visibility fields", () => {
    expect(validateProjectVisibilityInput({ id: "P-1" }).ok).toBe(false);
    expect(validateProjectVisibilityInput({ slug: "project-basa", cardMetaPublic: false }).ok).toBe(
      false,
    );
    expect(
      validateProjectVisibilityInput({ id: "P-1", slug: "project-basa", cardMetaPublic: false }).ok,
    ).toBe(false);
    expect(validateProjectVisibilityInput({ id: "P-1", cardMetaPublic: null }).ok).toBe(false);
    expect(validateProjectVisibilityInput({ id: "P-1", cardMetaPublic: "false" }).ok).toBe(false);
    expect(
      validateProjectVisibilityInput({ id: "P-1", detailsPublic: true, cardMetaPublic: 0 }).ok,
    ).toBe(false);
    expect(
      validateProjectVisibilityInput({ id: "P-1", cardMetaPublic: true, published: false }).ok,
    ).toBe(false);
  });
});

describe("card metadata storage contract", () => {
  const repository = readFileSync(
    join(__dirname, "../src/domain/supabase-board-repository.ts"),
    "utf8",
  );
  const route = readFileSync(join(__dirname, "../app/api/admin/projects/route.ts"), "utf8");

  it("maps the nullable column through the default and selects it in the admin response", () => {
    expect(repository).toContain("row.card_meta_public");
    expect(repository).toContain("card_meta_public: update.cardMetaPublic");
    expect(route).toContain("select=id,slug,status,details_public,card_meta_public");
  });

  it("adds a nullable column without a backfill or database default", () => {
    const migration = readFileSync(
      join(__dirname, "../supabase/migrations/20260927000003_project_card_meta_public.sql"),
      "utf8",
    );
    expect(migration).toContain("add column if not exists card_meta_public boolean");
    expect(migration).toContain("comment on column public.projects.card_meta_public");
    expect(migration).not.toMatch(/not null|default (true|false)/);
    expect(migration).not.toContain("update public.projects");
  });
});
