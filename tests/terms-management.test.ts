import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { SandboxAdminStore } from "@/server/admin/sandbox-store";
const resetSandboxAdminStore = () => Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
import { MIDYEAR_TERM_ID, PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
import { publicationBackedTerms, resolvePublicBoard } from "@/domain/public-board";

describe("Terms lifecycle", () => {
  it("preserves unique term identities when the year and semester of an existing draft change", async () => {
    resetSandboxAdminStore();
    const store = new SandboxAdminStore();
    const ctx = { actor: "terms-test", requestId: "terms-identity-test" };
    const input = {
      label: "Identity test",
      academicYear: "2040-2041",
      semester: "First Semester" as const,
      startsOn: "2040-08-01",
      endsOn: "2040-12-01",
      openingCents: 0,
    };
    const created = await store.createTerm(input, ctx);
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("creation failed");
    expect(
      (
        await store.updateTerm(
          created.data.id,
          { academicYear: "2041-2042", startsOn: "2041-08-01", endsOn: "2041-12-01" },
          { ...ctx, expectedUpdatedAt: created.data.updatedAt },
        )
      ).ok,
    ).toBe(true);
    expect(await store.createTerm(input, ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    const ids = (await store.listTerms()).map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    resetSandboxAdminStore();
  });
  it("creates a draft, refuses draft-current, publishes, switches exactly one current, archives and restores with CAS and audit", async () => {
    resetSandboxAdminStore();
    const store = new SandboxAdminStore();
    const ctx = { actor: "terms-test", requestId: "terms-test" };
    const created = await store.createTerm(
      {
        label: "Future council",
        academicYear: "2034-2035",
        semester: "First Semester",
        startsOn: "2034-08-01",
        endsOn: "2034-12-01",
        openingCents: 0,
      },
      ctx,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("creation failed");
    let term = created.data;
    expect(term.publicationStatus).toBe("draft");
    expect(term.updatedAt).toBeTruthy();
    const version = () => ({ ...ctx, expectedUpdatedAt: term.updatedAt });
    expect((await store.setCurrentTerm(term.id, version())).ok).toBe(false);
    const published = await store.publishTerm(term.id, version());
    expect(published.ok).toBe(true);
    if (!published.ok) throw new Error("publish failed");
    term = published.data;
    expect(
      (
        await store.updateTerm(
          term.id,
          { label: "Stale" },
          { ...ctx, expectedUpdatedAt: created.data.updatedAt },
        )
      ).ok,
    ).toBe(false);
    const current = await store.setCurrentTerm(term.id, version());
    expect(current.ok).toBe(true);
    if (!current.ok) throw new Error("switch failed");
    term = current.data;
    expect((await store.listTerms()).filter((t) => t.isCurrent).map((t) => t.id)).toEqual([
      term.id,
    ]);
    expect((await store.getCurrentTerm()).id).toBe(term.id);
    expect((await store.archiveTerm(term.id, "Closed council term", version())).ok).toBe(false);
    const old = (await store.listTerms()).find((t) => t.id !== term.id && t.isPublished)!;
    expect(
      (await store.setCurrentTerm(old.id, { ...ctx, expectedUpdatedAt: old.updatedAt })).ok,
    ).toBe(true);
    term = (await store.listTerms()).find((t) => t.id === term.id)!;
    const archived = await store.archiveTerm(term.id, "Closed council term", version());
    expect(archived.ok).toBe(true);
    if (!archived.ok) throw new Error("archive failed");
    term = archived.data;
    expect(term.publicationStatus).toBe("archived");
    expect(term.isPublished).toBe(false);
    const restored = await store.restoreTerm(term.id, version());
    expect(restored.ok && restored.data.publicationStatus).toBe("published");
    expect(
      (await store.listAudit(30)).filter((a) => a.entityId === term.id).map((a) => a.action),
    ).toEqual(
      expect.arrayContaining([
        "term.create",
        "term.publish",
        "term.current",
        "term.archive",
        "term.restore",
      ]),
    );
    resetSandboxAdminStore();
  });
  it("hides archived terms and their publications at the fixture public boundary", async () => {
    const dataset = {
      ...PUBLIC_BOARD_FIXTURE,
      terms: PUBLIC_BOARD_FIXTURE.terms.map((t) =>
        t.id === MIDYEAR_TERM_ID ? { ...t, publicationStatus: "archived" as const } : t,
      ),
    };
    const terms = publicationBackedTerms(dataset);
    expect(terms.every((t) => t.publicationStatus === "published")).toBe(true);
    expect(terms.some((t) => t.id === MIDYEAR_TERM_ID)).toBe(false);
    const board = resolvePublicBoard(dataset, "ay-2025-2026-midyear");
    expect(board.state === "ready" && board.term.id === MIDYEAR_TERM_ID).toBe(false);
  });
});
