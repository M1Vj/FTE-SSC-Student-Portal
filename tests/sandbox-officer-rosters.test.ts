import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));

import { PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import { sandboxPublicBoardRepository } from "@/domain/sandbox-public-board";
import { OfficerDirectory } from "@/components/public/officer-directory";
import { SandboxAdminStore } from "@/server/admin/sandbox-store";

beforeEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T00:00:00Z"));
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("sandbox public officer rosters", () => {
  it("creates an officer without a committee and accepts clearing a saved committee", async () => {
    const store = new SandboxAdminStore();
    const ctx = { actor: "roster-test", requestId: "optional-committee" };
    const created = await store.createOfficer(
      { name: "Synthetic officer", position: "Representative", officeHours: "" },
      ctx,
    );
    expect(created).toMatchObject({ ok: true, data: { committee: "" } });
    if (!created.ok) throw new Error("Officer was not created");
    await store.updateOfficer(created.data.id, { committee: "Education" }, ctx);
    expect(await store.updateOfficer(created.data.id, { committee: "  " }, ctx)).toMatchObject({
      ok: true,
      data: { committee: "" },
    });
    const board = await sandboxPublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("Expected a published officer board");
    const markup = renderToStaticMarkup(createElement(OfficerDirectory, board));
    expect(markup).toContain("Synthetic officer");
    expect(markup).toContain("Representative");
    expect(markup).not.toContain("Synthetic officer · <");
  });

  it("preserves the published second-semester fixture roster", async () => {
    const term = PUBLIC_BOARD_FIXTURE.terms.find((row) => row.name === "Second Semester")!;
    const fixture = PUBLIC_BOARD_FIXTURE.publications.find((row) => row.termId === term.id)!;
    expect(fixture.people.length).toBeGreaterThan(0);
    const board = await sandboxPublicBoardRepository.getPublicBoard(term.slug);
    if (board.state !== "ready") throw new Error("Expected a published historical board");
    expect(board.publication.people).toEqual(fixture.people);
    expect(board.publication.appointments).toEqual(fixture.appointments);
  });

  it("keeps current-term admin additions visible after reading a historical term", async () => {
    const store = new SandboxAdminStore();
    const added = await store.createOfficer(
      {
        name: "Sandbox roster regression",
        position: "Representative",
        committee: "Education",
        officeHours: "Mon 9–11 AM",
      },
      { actor: "roster-test", requestId: "roster-test" },
    );
    expect(added.ok).toBe(true);
    const past = PUBLIC_BOARD_FIXTURE.terms.find((row) => row.name === "Second Semester")!;
    await sandboxPublicBoardRepository.getPublicBoard(past.slug);
    const board = await sandboxPublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("Expected current board");
    expect(board.publication.people).toContainEqual(
      expect.objectContaining({ name: "Sandbox roster regression" }),
    );
  });

  it("keeps a sandbox-written past roster after the current term changes", async () => {
    const store = new SandboxAdminStore();
    const ctx = { actor: "roster-test", requestId: "managed-past-roster" };
    const past = (await store.listTerms()).find((row) => row.semester === "Second Semester")!;
    expect(
      (await store.setCurrentTerm(past.id, { ...ctx, expectedUpdatedAt: past.updatedAt })).ok,
    ).toBe(true);
    const added = await store.createOfficer(
      {
        name: "Managed past-term officer",
        position: "Representative",
        committee: "Education",
        officeHours: "Mon 9–11 AM",
      },
      ctx,
    );
    expect(added.ok).toBe(true);
    const current = (await store.listTerms()).find(
      (row) => row.id === PUBLIC_BOARD_FIXTURE.currentTermId,
    )!;
    expect(
      (await store.setCurrentTerm(current.id, { ...ctx, expectedUpdatedAt: current.updatedAt })).ok,
    ).toBe(true);
    const term = PUBLIC_BOARD_FIXTURE.terms.find((row) => row.id === past.id)!;
    const board = await sandboxPublicBoardRepository.getPublicBoard(term.slug);
    if (board.state !== "ready") throw new Error("Expected managed historical board");
    expect(board.publication.people).toEqual([
      expect.objectContaining({ name: "Managed past-term officer" }),
    ]);
  });

  it("keeps an explicitly emptied sandbox roster empty", async () => {
    const store = new SandboxAdminStore();
    for (const officer of await store.listOfficers()) {
      const result = await store.setOfficerActive(officer.id, false, {
        actor: "roster-test",
        requestId: "empty-roster",
        reason: "Verify explicitly emptied public sandbox roster",
        expectedUpdatedAt: officer.updatedAt,
      });
      expect(result.ok).toBe(true);
    }
    const board = await sandboxPublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("Expected current board");
    expect(board.publication.people).toEqual([]);
    expect(board.publication.appointments).toEqual([]);
  });

  it("leaves the production fixture repository unchanged", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const term = PUBLIC_BOARD_FIXTURE.terms.find((row) => row.name === "Second Semester")!;
    const fixture = PUBLIC_BOARD_FIXTURE.publications.find((row) => row.termId === term.id)!;
    const board = await sandboxPublicBoardRepository.getPublicBoard(term.slug);
    if (board.state !== "ready") throw new Error("Expected published fixture");
    expect(board.publication.people).toEqual(fixture.people);
    expect(board.publication.appointments).toEqual(fixture.appointments);
  });
});
