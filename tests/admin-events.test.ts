import { beforeEach, describe, expect, it, vi } from "vitest";
import { HISTORICAL_EVENTS } from "@/domain/events-fixture";

vi.mock("server-only", () => ({}));
beforeEach(() => {
  vi.resetModules();
  Reflect.deleteProperty(globalThis, "__fteAdminSandbox");
});
const ctx = { actor: "events@example.test", requestId: "evt-unit" };
const input = {
  termId: "TERM-2026-2027-FIRST",
  title: "zz-EVT learning day",
  slug: "zz-evt-learning-day",
  date: "2026-10-04",
  location: "Learning commons",
  summary: "Students share their classroom practice.",
  article: [{ heading: "Learning together", paragraphs: ["Students shared their lessons."] }],
  images: [
    {
      src: "/images/projects/project-basa-cover.jpg",
      alt: "Students reading",
      caption: "Reading day",
      isCover: true,
    },
  ],
};
async function store() {
  const { SandboxAdminStore } = await import("@/server/admin/sandbox-store");
  return new SandboxAdminStore();
}
async function draft() {
  const s = await store();
  const result = await s.createEvent(input, ctx);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("Creation failed");
  return { s, event: result.data };
}

describe("Events management", () => {
  it("preserves an event version across a module reload without a write", async () => {
    const { event } = await draft();
    vi.resetModules();
    const reloaded = await store();
    expect((await reloaded.getAdminEvent(event.id))?.updatedAt).toBe(event.updatedAt);
    expect(
      await reloaded.updateEvent(
        event.id,
        { summary: "Accepted after the store module reloads." },
        { ...ctx, expectedUpdatedAt: event.updatedAt },
      ),
    ).toMatchObject({ ok: true });
  });

  it("refuses an old store writer after a reloaded store accepts a newer edit", async () => {
    const { s, event } = await draft();
    vi.resetModules();
    const reloaded = await store();
    const current = await reloaded.getAdminEvent(event.id);
    expect(
      await reloaded.updateEvent(
        event.id,
        { summary: "Accepted from the reloaded store." },
        { ...ctx, expectedUpdatedAt: current!.updatedAt },
      ),
    ).toMatchObject({ ok: true });
    expect(
      await s.updateEvent(
        event.id,
        { summary: "Refused from the old store." },
        { ...ctx, expectedUpdatedAt: event.updatedAt },
      ),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect((await reloaded.getAdminEvent(event.id))?.summary).toBe(
      "Accepted from the reloaded store.",
    );
  });

  it("rechecks the event date before publishing after draft term dates change", async () => {
    const s = await store();
    const term = await s.createTerm(
      {
        academicYear: "2028-2029",
        semester: "First Semester",
        startsOn: "2028-08-01",
        endsOn: "2028-12-31",
        openingCents: 0,
      },
      ctx,
    );
    if (!term.ok) throw new Error("Term fixture failed");
    const created = await s.createEvent(
      { ...input, termId: term.data.id, date: "2028-10-04" },
      ctx,
    );
    if (!created.ok) throw new Error("Event fixture failed");
    expect(
      await s.updateTerm(
        term.data.id,
        { endsOn: "2028-09-30" },
        { ...ctx, expectedUpdatedAt: term.data.updatedAt },
      ),
    ).toMatchObject({ ok: true });
    expect(
      await s.setEventPublished(created.data.id, true, {
        ...ctx,
        expectedUpdatedAt: created.data.updatedAt,
      }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect((await s.getAdminEvent(created.data.id))?.published).toBe(false);
  });
  it("hides an event and its images when its published parent term is archived", async () => {
    const s = await store();
    const historical = HISTORICAL_EVENTS[0]!;
    const parent = (await s.listTerms()).find((term) => term.id === historical.termId)!;
    expect((await s.listPublicEvents(parent.id)).some((event) => event.id === historical.id)).toBe(
      true,
    );
    expect(
      await s.archiveTerm(parent.id, "Completed the term publication review", {
        ...ctx,
        expectedUpdatedAt: parent.updatedAt,
      }),
    ).toMatchObject({ ok: true });
    expect(await s.listPublicEvents(parent.id)).toEqual([]);
  });
  it("refuses an event outside its term so publication validation remains valid", async () => {
    const { s, event } = await draft();
    expect(
      await s.createEvent({ ...input, slug: "outside-term", date: "2027-01-01" }, ctx),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(
      await s.updateEvent(
        event.id,
        { date: "2027-01-01" },
        { ...ctx, expectedUpdatedAt: event.updatedAt },
      ),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect((await s.getAdminEvent(event.id))?.date).toBe(input.date);
  });
  it("creates a draft, publishes it and unpublishes with a reason", async () => {
    const { s, event } = await draft();
    expect(event.published).toBe(false);
    expect(event.updatedAt).toBeTruthy();
    expect((await s.listPublicEvents(input.termId)).some((e) => e.id === event.id)).toBe(false);
    const published = await s.setEventPublished(event.id, true, {
      ...ctx,
      expectedUpdatedAt: event.updatedAt,
    });
    expect(published.ok).toBe(true);
    if (!published.ok) throw new Error("Publish failed");
    expect((await s.listPublicEvents(input.termId)).some((e) => e.id === event.id)).toBe(true);
    expect(
      await s.setEventPublished(event.id, false, {
        ...ctx,
        expectedUpdatedAt: published.data.updatedAt,
      }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    const result = await s.setEventPublished(event.id, false, {
      ...ctx,
      expectedUpdatedAt: published.data.updatedAt,
      reason: "The programme needs another review.",
    });
    expect(result.ok).toBe(true);
    expect((await s.listPublicEvents(input.termId)).some((e) => e.id === event.id)).toBe(false);
    expect((await s.listEntityHistory("event", event.id)).map((e) => e.label)).toEqual([
      "Unpublished",
      "Published",
      "Created",
    ]);
  });
  it("refuses missing, blank and stale versions without losing the accepted edit", async () => {
    const { s, event } = await draft();
    for (const expectedUpdatedAt of [undefined, "", " "]) {
      expect(
        await s.updateEvent(event.id, { title: "Refused title" }, { ...ctx, expectedUpdatedAt }),
      ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    }
    const changed = await s.updateEvent(
      event.id,
      { title: "Accepted title" },
      { ...ctx, expectedUpdatedAt: event.updatedAt },
    );
    expect(changed.ok).toBe(true);
    expect(
      await s.updateEvent(
        event.id,
        { title: "Stale title" },
        { ...ctx, expectedUpdatedAt: event.updatedAt },
      ),
    ).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect((await s.getAdminEvent(event.id))?.title).toBe("Accepted title");
  });
  it("requires alt text, one cover and at most twelve images, and accepts zero", async () => {
    const { s, event } = await draft();
    const image = input.images[0]!;
    for (const images of [
      [{ ...image, alt: " " }],
      [{ ...image, isCover: false }],
      [image, image],
      Array.from({ length: 13 }, (_, i) => ({ ...image, isCover: i === 0 })),
    ]) {
      expect(
        await s.updateEvent(event.id, { images }, { ...ctx, expectedUpdatedAt: event.updatedAt }),
      ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    }
    expect((await s.getAdminEvent(event.id))?.images).toEqual(input.images);
    const result = await s.updateEvent(
      event.id,
      { images: [] },
      { ...ctx, expectedUpdatedAt: event.updatedAt },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Zero image save failed");
    expect(result.data.cover).toBe("");
  });
  it("refuses duplicate slugs per term and invalid calendar dates and unsafe image URLs", async () => {
    const { s } = await draft();
    expect(await s.createEvent(input, ctx)).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    for (const patch of [
      { date: "2026-02-30" },
      { images: [{ ...input.images[0], src: "javascript:alert(1)" }] },
      { article: [{ heading: "", paragraphs: ["text"] }] },
    ]) {
      expect(await s.createEvent({ ...input, slug: "another-event", ...patch }, ctx)).toMatchObject(
        { ok: false, error: { code: "invalid_input" } },
      );
    }
    const another = await s.createEvent(
      { ...input, termId: "TERM-2025-2026-SECOND", date: "2026-05-15" },
      ctx,
    );
    expect(another.ok).toBe(true);
  });
  it("requires corrections mode plus a reason to edit published content", async () => {
    const { s, event } = await draft();
    const published = await s.setEventPublished(event.id, true, {
      ...ctx,
      expectedUpdatedAt: event.updatedAt,
    });
    if (!published.ok) throw new Error("Publish failed");
    const v = {
      ...ctx,
      expectedUpdatedAt: published.data.updatedAt,
      reason: "Correct the event title for clarity.",
    };
    expect(await s.updateEvent(event.id, { title: "Correction" }, v)).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    await s.saveAdminSettings({ allowCorrections: true }, ctx);
    expect(
      await s.updateEvent(event.id, { title: "Correction" }, { ...v, reason: "" }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect((await s.updateEvent(event.id, { title: "Correction" }, v)).ok).toBe(true);
    expect((await s.listEntityHistory("event", event.id))[0]).toMatchObject({
      label: "Corrected",
      reason: v.reason,
    });
  });
  it("deletes with a current version and reason, retaining an audit and hiding publicly", async () => {
    const { s, event } = await draft();
    expect(
      await s.deleteEvent(event.id, { ...ctx, expectedUpdatedAt: event.updatedAt }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(
      await s.deleteEvent(event.id, {
        ...ctx,
        expectedUpdatedAt: event.updatedAt,
        reason: "Duplicate event entered by mistake.",
      }),
    ).toMatchObject({ ok: true, data: { id: event.id } });
    expect(await s.getAdminEvent(event.id)).toBeNull();
    expect((await s.listPublicEvents(input.termId)).some((e) => e.id === event.id)).toBe(false);
    expect((await s.listEntityHistory("event", event.id))[0]).toMatchObject({
      label: "Deleted",
      actor: ctx.actor,
      reason: "Duplicate event entered by mistake.",
    });
  });
});
