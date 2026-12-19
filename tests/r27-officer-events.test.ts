import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminEvent } from "@/domain/events";
import type { AdminTerm } from "@/domain/terms";
import {
  UNKNOWN_CREATE_MUTATION_APPLIED_MESSAGE,
  UNKNOWN_CREATE_NETWORK_MESSAGE,
  UNKNOWN_PUBLISH_NETWORK_MESSAGE,
  UNKNOWN_UPDATE_NETWORK_MESSAGE,
  applyEventTitleChange,
  clearEventFieldErrors,
  consumeCreatedEventNotice,
  describeEventCorrectionChanges,
  draftFor,
  eventCorrectionBannerCopy,
  eventCorrectionDialogDescription,
  eventDateHint,
  eventFieldId,
  eventFieldLabel,
  eventLockNoticeCopy,
  eventPublicHref,
  eventPublishStatusCopy,
  eventPublishToastCopy,
  eventReconciliationHref,
  eventUnpublishImpactCopy,
  eventVersionKey,
  inferServerFieldErrors,
  isNextRedirectError,
  isStaleIncomingEvent,
  isUnknownMutationResult,
  needsEventReload,
  patchEventImageByKey,
  reconcileIncomingEvent,
  rememberCreatedEventNotice,
  removeEventImageByKey,
  reorderEventImages,
  slugForEventTitle,
  validateEventDraft,
  type ImageDraft,
} from "@/components/admin/events/event-editor-helpers";
import { eventListHref, matchesEventSearch } from "@/components/admin/events/events-explorer";

const publishedTerm: AdminTerm = {
  id: "TERM-2026-2027-FIRST",
  academicYear: "2026-2027",
  semester: "First Semester",
  startsOn: "2026-08-01",
  endsOn: "2026-12-31",
  openingCents: 0,
  isCurrent: true,
  isPublished: true,
  publicationStatus: "published",
};

const draftTerm: AdminTerm = {
  id: "TERM-2027-2028-FIRST",
  academicYear: "2027-2028",
  semester: "First Semester",
  startsOn: "2027-08-01",
  endsOn: "2027-12-31",
  openingCents: 0,
  isCurrent: false,
  isPublished: false,
  publicationStatus: "draft",
};

const archivedTerm: AdminTerm = {
  id: "TERM-2025-2026-SECOND",
  academicYear: "2025-2026",
  semester: "Second Semester",
  startsOn: "2026-01-01",
  endsOn: "2026-05-31",
  openingCents: 0,
  isCurrent: false,
  isPublished: false,
  publicationStatus: "archived",
};

const terms: readonly AdminTerm[] = [publishedTerm, draftTerm, archivedTerm];

const sampleEvent: AdminEvent = {
  id: "EVT-2026-003",
  termId: publishedTerm.id,
  slug: "future-teachers-learning-day",
  title: "Future Teachers’ Learning Day",
  date: "2026-09-03",
  location: "FTE Learning Commons",
  summary: "Practice lessons and peer feedback.",
  cover: "/images/projects/community-teaching-clinic-cover.jpg",
  imageDescription: "Students gathered for a classroom learning workshop",
  article: [{ heading: "Overview", paragraphs: ["Students practiced lesson demos."] }],
  images: [
    {
      src: "/images/projects/community-teaching-clinic-cover.jpg",
      alt: "Students gathered for a classroom learning workshop",
      caption: "Opening session",
      isCover: true,
    },
  ],
  published: true,
  updatedAt: "2026-10-04T00:00:00.000Z",
};

describe("R27 officer events helpers", () => {
  it("strips trailing hyphens when auto-generating a slug from an 80+ character title", () => {
    const title =
      "Annual General Assembly and Student Council Leadership Training Workshop on the Campus";
    const slug = slugForEventTitle(title);
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith("-")).toBe(false);
    expect(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)).toBe(true);

    const initial = draftFor(null, publishedTerm.id);
    const updated = applyEventTitleChange(initial, title, false);
    expect(updated.slugUpdated).toBe(true);
    expect(updated.draft.slug).toBe(slug);

    const customized = { ...updated.draft, slug: "custom-slug" };
    const afterCustomTitle = applyEventTitleChange(customized, "New Title", false);
    expect(afterCustomTitle.slugUpdated).toBe(false);
    expect(afterCustomTitle.draft.slug).toBe("custom-slug");

    const savedEdit = applyEventTitleChange(
      draftFor(sampleEvent, publishedTerm.id),
      "Renamed",
      true,
    );
    expect(savedEdit.slugUpdated).toBe(false);
    expect(savedEdit.draft.slug).toBe(sampleEvent.slug);
  });

  it("validates all fields in form order including term date bounds", () => {
    const draft = {
      ...draftFor(null, publishedTerm.id),
      title: "",
      slug: "Bad Slug",
      date: "2027-01-15",
      location: "",
      summary: "",
      article: [{ key: "b1", heading: "", paragraphs: "   " }],
      images: [{ key: "i1", src: "", alt: "", caption: "", isCover: false }],
    };

    const errors = validateEventDraft(draft, terms);
    expect(Object.keys(errors)).toEqual([
      "title",
      "slug",
      "date",
      "location",
      "summary",
      "article.0.heading",
      "article.0.paragraphs",
      "images.0.src",
      "images.0.alt",
      "images",
    ]);
    expect(errors.date).toBe(eventDateHint(publishedTerm));
    expect(eventFieldId("images.0.alt")).toBe("evt-images-0-alt");
    expect(eventFieldLabel("slug")).toBe("Web address");
    expect(eventFieldLabel("article.0.heading")).toBe("Section 1 heading");
    expect(eventFieldLabel("images.0.alt")).toBe("Image 1 alt text");

    // Matches parseId(termId, 128) and parseEventPatch calendar date checks
    const invalidTermAndDate = {
      ...draftFor(sampleEvent, "TERM invalid!"),
      termId: "TERM invalid!",
      date: "2026-02-30",
    };
    const patchAlignedErrors = validateEventDraft(invalidTermAndDate, []);
    expect(patchAlignedErrors.termId).toBe("Choose an existing term.");
    expect(patchAlignedErrors.date).toBe("Enter a valid calendar date.");

    // Existing saved event validates date against savedTermId and does not re-fail locked termId
    const existingErrors = validateEventDraft(
      { ...draftFor(sampleEvent, publishedTerm.id), termId: "TERM invalid!", date: "2027-01-15" },
      terms,
      { savedTermId: publishedTerm.id },
    );
    expect(existingErrors.termId).toBeUndefined();
    expect(existingErrors.date).toBe(eventDateHint(publishedTerm));

    // One-shot created notice handoff without component-file module globals
    rememberCreatedEventNotice("EVT-NEW-1", "Event saved");
    expect(consumeCreatedEventNotice("EVT-OTHER")).toBeNull();
    expect(consumeCreatedEventNotice("EVT-NEW-1")).toBe("Event saved");
    expect(consumeCreatedEventNotice("EVT-NEW-1")).toBeNull();
  });

  it("clears only edited field errors and clears date error when term changes", () => {
    const current = {
      title: "Enter a title.",
      date: "Choose a date within this term.",
      termId: "Choose an existing term.",
      "images.0.alt": "Describe this image.",
    };
    expect(clearEventFieldErrors(current, ["title"])).toEqual({
      date: "Choose a date within this term.",
      termId: "Choose an existing term.",
      "images.0.alt": "Describe this image.",
    });
    expect(clearEventFieldErrors(current, ["termId", "date"])).toEqual({
      title: "Enter a title.",
      "images.0.alt": "Describe this image.",
    });

    const multiImageErrors = {
      images: "Choose one cover image.",
      "images.0.src": "Upload an image or remove this entry.",
      "images.0.alt": "Describe this image.",
      "images.1.src": "Upload an image or remove this entry.",
      "images.1.alt": "Describe this image.",
    };
    expect(clearEventFieldErrors(multiImageErrors, ["images.0.src", "images"])).toEqual({
      "images.0.alt": "Describe this image.",
      "images.1.src": "Upload an image or remove this entry.",
      "images.1.alt": "Describe this image.",
    });
    expect(clearEventFieldErrors(multiImageErrors, ["images"])).toEqual({});
  });

  it("maps live Supabase errors, classifies unknown results, and builds reconciliation links", () => {
    expect(
      inferServerFieldErrors({ message: "That web address is already in use in this term." }),
    ).toEqual({ slug: "Choose a different web address." });
    expect(
      inferServerFieldErrors({ message: "Choose a date within this term." }, publishedTerm),
    ).toEqual({ date: eventDateHint(publishedTerm) });

    expect(
      needsEventReload({
        code: "conflict",
        message: "Someone changed this item. Reload and review.",
      }),
    ).toBe(true);
    expect(
      needsEventReload({
        code: "conflict",
        message: "The event already has this publication status.",
      }),
    ).toBe(true);
    expect(
      needsEventReload({
        code: "upstream_error",
        message: "The event result could not be verified.",
        mutationApplied: true,
      }),
    ).toBe(true);
    expect(
      isUnknownMutationResult({
        code: "upstream_error",
        message: "Temporary upstream failure.",
      }),
    ).toBe(true);
    expect(
      isUnknownMutationResult({
        code: "conflict",
        message: "That web address is already in use in this term.",
      }),
    ).toBe(false);
    expect(
      needsEventReload({
        code: "conflict",
        message: "That web address is already in use in this term.",
      }),
    ).toBe(false);

    expect(isNextRedirectError({ digest: "NEXT_REDIRECT;replace;/access;307;" })).toBe(true);
    expect(isNextRedirectError(new Error("Failed to fetch"))).toBe(false);

    expect(
      eventReconciliationHref({
        slug: "autumn-assembly",
        title: "Autumn Assembly",
        termId: publishedTerm.id,
      }),
    ).toBe("/admin/events?q=autumn-assembly&term=TERM-2026-2027-FIRST");
    expect(
      eventReconciliationHref({
        slug: "   ",
        title: "Autumn Assembly",
        termId: publishedTerm.id,
      }),
    ).toBe("/admin/events?q=Autumn+Assembly&term=TERM-2026-2027-FIRST");
    expect(eventReconciliationHref({ slug: "", title: "" })).toBe("/admin/events");
  });

  it("patches concurrent image uploads by stable key and preserves one cover on removal", () => {
    const initial = [
      { key: "k1", src: "", alt: "First", caption: "", isCover: true },
      { key: "k2", src: "", alt: "Second", caption: "", isCover: false },
    ];
    const reordered = reorderEventImages(initial, 0, 1);
    const afterFirst = patchEventImageByKey(reordered, "k1", { src: "/images/first.jpg" });
    const afterSecond = patchEventImageByKey(afterFirst, "k2", { src: "/images/second.jpg" });
    expect(afterSecond.find((img) => img.key === "k1")?.src).toBe("/images/first.jpg");
    expect(afterSecond.find((img) => img.key === "k2")?.src).toBe("/images/second.jpg");

    const afterRemovingCover = removeEventImageByKey(afterSecond, "k1");
    expect(afterRemovingCover).toHaveLength(1);
    expect(afterRemovingCover[0]?.key).toBe("k2");
    expect(afterRemovingCover[0]?.isCover).toBe(true);
  });

  it("shows the changed end of long image names without exposing URL parameters", () => {
    const prefix = "https://cdn.example.test/" + "long-".repeat(20);
    const withFile = (name: string) =>
      draftFor(
        {
          ...sampleEvent,
          images: [{ src: prefix + name + "?draft=1", alt: "Workshop", isCover: true }],
        },
        publishedTerm.id,
      );
    const changes = describeEventCorrectionChanges(withFile("before.jpg"), withFile("after.jpg"));
    expect(changes).toHaveLength(1);
    expect(changes[0]?.from).toContain("before.jpg");
    expect(changes[0]?.to).toContain("after.jpg");
    expect(JSON.stringify(changes)).not.toContain("draft=");
  });

  it("produces distinct, unique, safe correction diffs for paragraphs, photo swaps, captions, reorders, and deep edits", () => {
    const longLead =
      "Students from across the college participated in collaborative workshops and mentoring sessions throughout the morning schedule. ".repeat(
        4,
      );
    const richEvent: AdminEvent = {
      ...sampleEvent,
      summary: `${longLead}Original venue Room 101.`,
      article: [
        {
          heading: "Overview",
          paragraphs: [
            `${longLead}Practice lessons start at 8:00 AM in Hall A.`,
            "Closing reflections follow lunch.",
          ],
        },
      ],
      images: [
        {
          src: "https://admin:topsecret@cdn.example.test/events/old-cover.jpg?token=priv123#frag",
          alt: "Workshop photo",
          caption: `${longLead}First row photo.`,
          isCover: true,
        },
        {
          src: "/images/projects/project-basa-cover.jpg",
          alt: "Workshop photo",
          caption: "Afternoon breakout",
          isCover: false,
        },
      ],
    };
    const base = draftFor(richEvent, publishedTerm.id);

    // 1. Changed paragraph far inside long string (same heading, same section count)
    const paragraphEdit = {
      ...base,
      article: [
        {
          ...base.article[0]!,
          paragraphs: `${longLead}Practice lessons start at 9:30 AM in Hall B.\n\nClosing reflections follow lunch.`,
        },
      ],
    };
    const paragraphDiff = describeEventCorrectionChanges(base, paragraphEdit);
    expect(paragraphDiff).toHaveLength(1);
    expect(paragraphDiff[0]?.label).toBe("Section 1 paragraph 1");
    expect(paragraphDiff[0]?.from).not.toBe(paragraphDiff[0]?.to);
    expect(paragraphDiff[0]?.from).toContain("8:00 AM in Hall A");
    expect(paragraphDiff[0]?.to).toContain("9:30 AM in Hall B");

    // 2. Same-alt photo replacement strips credentials, query parameters, and hash fragments
    const photoReplaceEdit = {
      ...base,
      images: [
        {
          ...base.images[0]!,
          src: "https://officer:pass999@cdn.example.test/events/new-cover.webp?sig=secret777#top",
        },
        base.images[1]!,
      ],
    };
    const photoReplaceDiff = describeEventCorrectionChanges(base, photoReplaceEdit);
    expect(photoReplaceDiff).toEqual([
      { label: "Image 1 file", from: "old-cover.jpg", to: "new-cover.webp" },
    ]);
    expect(JSON.stringify(photoReplaceDiff)).not.toMatch(
      /topsecret|pass999|priv123|secret777|token=|sig=|#frag|#top/,
    );

    // 2b. Replacement where only stripped query/credentials changed still produces distinct safe values
    const queryOnlyReplaceEdit = {
      ...base,
      images: [
        {
          ...base.images[0]!,
          src: "https://other:pw@cdn.example.test/events/old-cover.jpg?token=priv456",
        },
        base.images[1]!,
      ],
    };
    const queryOnlyDiff = describeEventCorrectionChanges(base, queryOnlyReplaceEdit);
    expect(queryOnlyDiff).toEqual([
      {
        label: "Image 1 file",
        from: "old-cover.jpg (previous file)",
        to: "old-cover.jpg (updated file)",
      },
    ]);
    expect(JSON.stringify(queryOnlyDiff)).not.toMatch(/priv123|priv456|topsecret|other:pw/);

    // 3. Caption-only edit (far inside a long caption)
    const captionEdit = {
      ...base,
      images: [{ ...base.images[0]!, caption: `${longLead}Second row photo.` }, base.images[1]!],
    };
    const captionDiff = describeEventCorrectionChanges(base, captionEdit);
    expect(captionDiff).toHaveLength(1);
    expect(captionDiff[0]?.label).toBe("Image 1 caption");
    expect(captionDiff[0]?.from).not.toBe(captionDiff[0]?.to);
    expect(captionDiff[0]?.from).toContain("First row photo");
    expect(captionDiff[0]?.to).toContain("Second row photo");

    // 4. Reorder-only edit even when both images share identical alt text
    const reorderEdit = {
      ...base,
      images: [base.images[1]!, base.images[0]!],
    };
    const reorderDiff = describeEventCorrectionChanges(base, reorderEdit);
    expect(reorderDiff).toHaveLength(1);
    expect(reorderDiff[0]?.label).toBe("Image order");
    expect(reorderDiff[0]?.from).not.toBe(reorderDiff[0]?.to);
    expect(reorderDiff[0]?.from).toContain("old-cover.jpg");
    expect(reorderDiff[0]?.to).toContain("project-basa-cover.jpg");

    // 5. Combined edit: deep summary edit, paragraph edit, added image, cover change, unique keys, no raw JSON
    const combinedEdit = {
      ...base,
      date: "2026-09-05",
      summary: `${longLead}Updated venue Room 204.`,
      article: [
        ...base.article,
        { key: "b-new", heading: "Schedule", paragraphs: "Doors open at 8:00 AM." },
      ],
      images: [
        { ...base.images[0]!, isCover: false },
        { ...base.images[1]!, isCover: true },
        {
          key: "k3",
          src: "https://user:pw@cdn.example.test/events/extra.webp?token=hide",
          alt: "Panel speakers",
          caption: "Q&A",
          isCover: false,
        },
      ],
    };
    const combinedDiff = describeEventCorrectionChanges(base, combinedEdit);
    const labels = combinedDiff.map((entry) => entry.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const entry of combinedDiff) {
      expect(entry.from).not.toBe(entry.to);
      expect(entry.from).not.toContain('{"');
      expect(entry.to).not.toContain('{"');
    }
    expect(JSON.stringify(combinedDiff)).not.toMatch(/user:pw|token=hide|priv123|topsecret/);
    expect(labels).toContain("Date");
    expect(labels).toContain("Summary");
    expect(labels).toContain("Section 2 (added)");
    expect(labels).toContain("Image 3 (added)");
    expect(labels).toContain("Cover image");
  });

  it("keeps image reorder summaries unambiguous when only some alt texts repeat", () => {
    const base = draftFor(
      {
        ...sampleEvent,
        images: [
          {
            src: "https://u:pw@cdn.example.test/e/a.jpg?token=s1",
            alt: "Stage",
            caption: "",
            isCover: true,
          },
          { src: "/images/projects/b.jpg?sig=s2", alt: "Stage", caption: "", isCover: false },
          { src: "/images/projects/c.jpg", alt: "Crowd", caption: "", isCover: false },
        ],
      },
      publishedTerm.id,
    );
    const [a, b, c] = base.images as [ImageDraft, ImageDraft, ImageDraft];
    const cab = describeEventCorrectionChanges(base, { ...base, images: [c, a, b] });
    const cba = describeEventCorrectionChanges(base, { ...base, images: [c, b, a] });
    expect(cab).toHaveLength(1);
    expect(cab[0]?.label).toBe("Image order");
    expect(cab[0]?.to).toBe("1. Crowd (c.jpg); 2. Stage (a.jpg); 3. Stage (b.jpg)");
    expect(cba[0]?.to).toBe("1. Crowd (c.jpg); 2. Stage (b.jpg); 3. Stage (a.jpg)");
    expect(JSON.stringify([cab, cba])).not.toMatch(/pw|token|sig|s1|s2|cdn\.example/);

    const sameFile = draftFor(
      {
        ...sampleEvent,
        images: [
          { src: "/images/one/photo.jpg", alt: "Stage", caption: "Left", isCover: true },
          { src: "/images/two/photo.jpg", alt: "Stage", caption: "Right", isCover: false },
          { src: "/images/projects/c.jpg", alt: "Crowd", caption: "", isCover: false },
        ],
      },
      publishedTerm.id,
    );
    const [p, q, r] = sameFile.images as [ImageDraft, ImageDraft, ImageDraft];
    const origin = describeEventCorrectionChanges(sameFile, { ...sameFile, images: [r, q, p] });
    expect(origin[0]?.label).toBe("Image order");
    expect(origin[0]?.to).toBe(
      "1. Crowd (c.jpg, photo 3); 2. Stage (photo.jpg, photo 2); 3. Stage (photo.jpg, photo 1)",
    );

    const distinct = draftFor(
      {
        ...sampleEvent,
        images: [
          { src: "/images/projects/a.jpg", alt: "Stage", caption: "", isCover: true },
          { src: "/images/projects/c.jpg", alt: "Crowd", caption: "", isCover: false },
        ],
      },
      publishedTerm.id,
    );
    const swapped = describeEventCorrectionChanges(distinct, {
      ...distinct,
      images: [distinct.images[1]!, distinct.images[0]!],
    });
    expect(swapped[0]).toEqual({
      label: "Image order",
      from: "1. Stage; 2. Crowd",
      to: "1. Crowd; 2. Stage",
    });
  });

  it("makes student visibility clear for visible, draft, and archived terms across publish and correction UI", () => {
    expect(eventPublicHref(sampleEvent, publishedTerm)).toBe(
      "/events/future-teachers-learning-day?term=ay-2026-2027-first-semester",
    );
    expect(eventPublicHref({ ...sampleEvent, termId: draftTerm.id }, draftTerm)).toBeUndefined();
    expect(
      eventPublicHref({ ...sampleEvent, termId: archivedTerm.id }, archivedTerm),
    ).toBeUndefined();

    // Publish section copy
    expect(
      eventPublishStatusCopy({
        saved: { ...sampleEvent, published: false },
        term: publishedTerm,
        correcting: false,
      }),
    ).toContain("visible to students immediately");
    expect(
      eventPublishStatusCopy({
        saved: { ...sampleEvent, termId: archivedTerm.id, published: true },
        term: archivedTerm,
        correcting: false,
      }),
    ).toContain("students cannot see it because its term is archived");
    expect(
      eventPublishStatusCopy({
        saved: { ...sampleEvent, termId: draftTerm.id, published: false },
        term: draftTerm,
        correcting: false,
      }),
    ).toContain("term is still a draft");

    // Lock notice keeps required phrase and explains student visibility
    expect(eventLockNoticeCopy(publishedTerm)).toContain(
      "This event is published. Ordinary edits are locked.",
    );
    expect(eventLockNoticeCopy(publishedTerm)).toContain("Students can see it");
    expect(eventLockNoticeCopy(draftTerm)).toContain(
      "Students cannot see it until its term is published",
    );
    expect(eventLockNoticeCopy(archivedTerm)).toContain(
      "Students cannot see it because its term is archived",
    );

    // Correction banner & dialog descriptions distinguish visible vs hidden terms
    expect(eventCorrectionBannerCopy(publishedTerm)).toContain(
      "saving updates the public page immediately",
    );
    expect(eventCorrectionBannerCopy(draftTerm)).toContain("Students cannot see it yet");
    expect(eventCorrectionBannerCopy(archivedTerm)).toContain("without making it public");
    expect(eventCorrectionDialogDescription(publishedTerm)).toContain(
      "Students see this event now",
    );
    expect(eventCorrectionDialogDescription(draftTerm)).toContain("once the term is published");
    expect(eventCorrectionDialogDescription(archivedTerm)).toContain(
      "without showing it to students",
    );

    // Unpublish impact copy & publish toast distinguish visible vs hidden terms
    expect(eventUnpublishImpactCopy(publishedTerm)).toContain(
      "removes this event from the public events list immediately",
    );
    expect(eventUnpublishImpactCopy(draftTerm)).toContain("Students cannot see this event yet");
    expect(eventUnpublishImpactCopy(archivedTerm)).toContain(
      "Students cannot see this event because its term is archived",
    );
    expect(eventPublishToastCopy(true, publishedTerm, false)).toContain("Students can see it now");
    expect(eventPublishToastCopy(true, draftTerm, true)).toContain(
      "stays hidden until its term is published",
    );
    expect(eventPublishToastCopy(true, archivedTerm, false)).toContain(
      "stays hidden because its term is archived",
    );
  });

  it("reconciles incoming versions without overwriting unsaved work or reverting freshly saved responses", () => {
    const eventA: AdminEvent = { ...sampleEvent, updatedAt: "2026-10-04T00:00:00.000Z" };
    const eventB: AdminEvent = {
      ...sampleEvent,
      summary: "Version B summary",
      updatedAt: "2026-10-04T01:00:00.000Z",
    };
    const eventC: AdminEvent = {
      ...sampleEvent,
      summary: "Version C summary",
      updatedAt: "2026-10-04T02:00:00.000Z",
    };
    const olderA: AdminEvent = { ...sampleEvent, updatedAt: "2026-10-03T23:00:00.000Z" };

    // Clean editor auto-adopts newer B
    expect(
      reconcileIncomingEvent({
        incoming: eventB,
        saved: eventA,
        pendingIncoming: null,
        acknowledgedPropKey: eventVersionKey(eventA),
        preserveDraft: false,
      }),
    ).toEqual({ action: "adopt", event: eventB });

    // Dirty editor queues B, advances queue to C, ignores stale B after C
    expect(
      reconcileIncomingEvent({
        incoming: eventB,
        saved: eventA,
        pendingIncoming: null,
        acknowledgedPropKey: eventVersionKey(eventA),
        preserveDraft: true,
      }),
    ).toEqual({ action: "queue", event: eventB });
    expect(
      reconcileIncomingEvent({
        incoming: eventC,
        saved: eventA,
        pendingIncoming: eventB,
        acknowledgedPropKey: eventVersionKey(eventB),
        preserveDraft: true,
      }),
    ).toEqual({ action: "queue", event: eventC });
    expect(
      reconcileIncomingEvent({
        incoming: eventB,
        saved: eventA,
        pendingIncoming: eventC,
        acknowledgedPropKey: eventVersionKey(eventC),
        preserveDraft: true,
      }),
    ).toEqual({ action: "ignore" });

    // Freshly saved B must never revert to old prop A or even older prop olderA
    expect(isStaleIncomingEvent(eventA, eventB, eventVersionKey(eventA))).toBe(true);
    expect(isStaleIncomingEvent(olderA, eventB, eventVersionKey(eventA))).toBe(true);
    expect(
      reconcileIncomingEvent({
        incoming: eventA,
        saved: eventB,
        pendingIncoming: null,
        acknowledgedPropKey: eventVersionKey(eventA),
        preserveDraft: false,
      }),
    ).toEqual({ action: "ignore" });
    expect(
      reconcileIncomingEvent({
        incoming: olderA,
        saved: eventB,
        pendingIncoming: null,
        acknowledgedPropKey: eventVersionKey(eventA),
        preserveDraft: false,
      }),
    ).toEqual({ action: "ignore" });
  });

  it("trims whitespace search, omits default sort=newest, and matches slug in list", () => {
    expect(eventListHref(new URLSearchParams("keep=evt&q=assembly"), { q: "   " })).toBe(
      "/admin/events?keep=evt",
    );
    expect(eventListHref(new URLSearchParams("keep=evt&q=assembly"), { q: "  hall  " })).toBe(
      "/admin/events?keep=evt&q=hall",
    );
    expect(eventListHref(new URLSearchParams("keep=evt&sort=title"), { sort: "newest" })).toBe(
      "/admin/events?keep=evt",
    );
    expect(eventListHref(new URLSearchParams("keep=evt"), { sort: "title" })).toBe(
      "/admin/events?keep=evt&sort=title",
    );

    expect(matchesEventSearch(sampleEvent, "future-teachers-learning-day")).toBe(true);
    expect(matchesEventSearch(sampleEvent, "Learning Commons")).toBe(true);
    expect(matchesEventSearch(sampleEvent, "   ")).toBe(true);
    expect(matchesEventSearch(sampleEvent, "nonexistent-event")).toBe(false);
  });
});

// Stateful hook harness for executable EventEditorClient component regressions in Node.
const harness = vi.hoisted(() => {
  type DialogView = {
    id: string;
    title: string;
    description?: string;
    body: unknown;
    footer?: unknown;
    headerExtra?: unknown;
  };
  const state = {
    states: [] as unknown[],
    refs: [] as Array<{ current: unknown }>,
    stateIndex: 0,
    refIndex: 0,
    rendering: false,
    updatedDuringRender: false,
    uploading: false,
    dialogStack: [] as DialogView[],
    pendingPromises: [] as Promise<unknown>[],
    routerReplace: vi.fn(),
    routerRefresh: vi.fn(),
    toast: vi.fn(),
    unsavedGuard: vi.fn(),
    createEventAction: vi.fn(),
    updateEventAction: vi.fn(),
    setEventPublishedAction: vi.fn(),
    loadEventAction: vi.fn(),
  };

  return {
    state,
    reset() {
      state.states = [];
      state.refs = [];
      state.stateIndex = 0;
      state.refIndex = 0;
      state.rendering = false;
      state.updatedDuringRender = false;
      state.uploading = false;
      state.dialogStack = [];
      state.pendingPromises = [];
      state.routerReplace.mockReset();
      state.routerRefresh.mockReset();
      state.toast.mockReset();
      state.unsavedGuard.mockReset();
      state.createEventAction.mockReset();
      state.updateEventAction.mockReset();
      state.setEventPublishedAction.mockReset();
      state.loadEventAction.mockReset();
    },
    async flush() {
      while (state.pendingPromises.length > 0) {
        const batch = state.pendingPromises.splice(0);
        await Promise.allSettled(batch);
      }
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/image", () => ({
  default: () => null,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: harness.state.routerReplace,
    refresh: harness.state.routerRefresh,
  }),
}));
vi.mock("@/server/admin/actions/events", () => ({
  createEventAction: (...args: unknown[]) => harness.state.createEventAction(...args),
  updateEventAction: (...args: unknown[]) => harness.state.updateEventAction(...args),
  setEventPublishedAction: (...args: unknown[]) => harness.state.setEventPublishedAction(...args),
  loadEventAction: (...args: unknown[]) => harness.state.loadEventAction(...args),
}));
vi.mock("@/components/admin/public-image-upload", () => ({
  PublicImageUpload: () => null,
  useImageUploads: () => ({
    uploading: harness.state.uploading,
    onBusyChange: vi.fn(),
    isUploading: () => harness.state.uploading,
  }),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => {
    const states = harness.state.states;
    const idx = harness.state.stateIndex++;
    if (!(idx in states)) {
      states[idx] = typeof initial === "function" ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      const prev = states[idx];
      const value = typeof next === "function" ? (next as (p: unknown) => unknown)(prev) : next;
      states[idx] = value;
      if (harness.state.rendering && !Object.is(prev, value)) {
        harness.state.updatedDuringRender = true;
      }
    };
    return [states[idx], setState];
  },
  useEffect: () => undefined,
  useCallback: (fn: unknown) => fn,
  useRef: (initial: unknown) => {
    const idx = harness.state.refIndex++;
    if (!(idx in harness.state.refs)) {
      harness.state.refs[idx] = { current: initial };
    }
    return harness.state.refs[idx];
  },
  useTransition: () => [
    false,
    (fn: () => unknown) => {
      const result = fn();
      if (result && typeof (result as Promise<unknown>).then === "function") {
        harness.state.pendingPromises.push(result as Promise<unknown>);
      }
    },
  ],
}));
vi.mock("@/components/admin/ui", async (original) => ({
  ...(await original<typeof import("@/components/admin/ui")>()),
  useToast: () => harness.state.toast,
  usePageTitle: () => undefined,
  useUnsavedChangesGuard: (dirty: boolean) => harness.state.unsavedGuard(dirty),
  useDialogStack: () => ({
    get stack() {
      return harness.state.dialogStack;
    },
    get current() {
      return harness.state.dialogStack[harness.state.dialogStack.length - 1] ?? null;
    },
    get depth() {
      return harness.state.dialogStack.length;
    },
    push: (view: { id: string; title: string; body: unknown }) => {
      harness.state.dialogStack = [...harness.state.dialogStack, view];
    },
    pop: () => {
      if (harness.state.dialogStack.length > 1) {
        harness.state.dialogStack = harness.state.dialogStack.slice(0, -1);
      }
    },
    replace: (view: { id: string; title: string; body: unknown }) => {
      harness.state.dialogStack =
        harness.state.dialogStack.length === 0
          ? [view]
          : [...harness.state.dialogStack.slice(0, -1), view];
    },
    reset: (view?: { id: string; title: string; body: unknown } | null) => {
      harness.state.dialogStack = view ? [view] : [];
    },
  }),
}));

describe("EventEditorClient stateful UI regressions", () => {
  type NodeProps = Record<string, unknown>;

  beforeEach(() => {
    harness.reset();
    vi.stubGlobal("window", {
      requestAnimationFrame: () => 0,
      setTimeout: () => 0,
      clearTimeout: () => undefined,
    });
    vi.stubGlobal("document", {
      documentElement: { dataset: {}, removeAttribute: () => undefined },
      getElementById: () => null,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function collectElements(node: unknown, out: Array<{ type: unknown; props: NodeProps }> = []) {
    if (Array.isArray(node)) {
      node.forEach((child) => collectElements(child, out));
      return out;
    }
    if (!node || typeof node !== "object" || !("props" in node)) return out;
    const element = node as { type?: unknown; props: NodeProps };
    out.push({ type: element.type, props: element.props });
    for (const slot of ["children", "footer", "history", "preview", "headerExtra", "body"]) {
      if (element.props[slot] !== undefined) collectElements(element.props[slot], out);
    }
    if (
      element.props.stack &&
      typeof element.props.stack === "object" &&
      "current" in (element.props.stack as Record<string, unknown>)
    ) {
      const current = (element.props.stack as { current: NodeProps | null }).current;
      if (current) {
        out.push({ type: "DialogView", props: current });
        for (const slot of ["body", "footer", "headerExtra"]) {
          if (current[slot] !== undefined) collectElements(current[slot], out);
        }
      }
    }
    return out;
  }

  function textOf(node: unknown): string {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(textOf).join("");
    if (node && typeof node === "object" && "props" in node) {
      const props = (node as { props: NodeProps }).props;
      return textOf(props.children);
    }
    return "";
  }

  async function renderEditor(props: {
    event: AdminEvent | null;
    terms?: readonly AdminTerm[];
    currentTermId?: string;
    allowCorrections?: boolean;
  }) {
    const { EventEditorClient } = await import("@/components/admin/events/event-editor-client");
    let tree: unknown;
    for (let pass = 0; pass < 10; pass += 1) {
      harness.state.stateIndex = 0;
      harness.state.refIndex = 0;
      harness.state.rendering = true;
      harness.state.updatedDuringRender = false;
      tree = EventEditorClient({
        event: props.event,
        terms: props.terms ?? terms,
        currentTermId: props.currentTermId ?? publishedTerm.id,
        allowCorrections: props.allowCorrections ?? false,
      });
      harness.state.rendering = false;
      if (!harness.state.updatedDuringRender) break;
    }
    const nodes = collectElements(tree);
    return { tree, nodes };
  }

  function findById(nodes: Array<{ type: unknown; props: NodeProps }>, id: string) {
    return nodes.find((node) => node.props.id === id)?.props;
  }

  function findButton(nodes: Array<{ type: unknown; props: NodeProps }>, label: string) {
    return nodes.find((node) => {
      if (textOf(node.props.children).trim() !== label) return false;
      if (node.type === "button") return true;
      if (typeof node.type === "function") {
        return (node.type as { name?: string }).name === "Button";
      }
      if (typeof node.type === "object" && node.type !== null && "render" in node.type) {
        return ((node.type as { render?: { name?: string } }).render?.name ?? "") === "Button";
      }
      return typeof node.props.onClick === "function";
    })?.props;
  }

  it("renders mobile-safe slug attrs, term date bounds, lock notice visibility, and correction dialog context", async () => {
    const { nodes: draftNodes } = await renderEditor({ event: null });
    expect(findById(draftNodes, "evt-slug")).toMatchObject({
      autoCapitalize: "none",
      autoComplete: "off",
      spellCheck: false,
    });
    expect(findById(draftNodes, "evt-date")).toMatchObject({
      min: publishedTerm.startsOn,
      max: publishedTerm.endsOn,
      hint: eventDateHint(publishedTerm),
    });

    harness.reset();
    const hiddenEvent: AdminEvent = { ...sampleEvent, termId: draftTerm.id, date: "2027-09-03" };
    // Even if currentTermId points to a published term, visibility must follow saved.termId (draftTerm)
    const { nodes: lockedNodes } = await renderEditor({
      event: hiddenEvent,
      currentTermId: publishedTerm.id,
      allowCorrections: true,
    });
    const lockNotice = lockedNodes.find(
      (node) => node.props.className === "project-editor-lock-notice",
    );
    expect(textOf(lockNotice?.props.children)).toContain(
      "This event is published. Ordinary edits are locked.",
    );
    expect(textOf(lockNotice?.props.children)).toContain(
      "Students cannot see it until its term is published.",
    );
    const toolbar = lockedNodes.find((node) => "publicHref" in node.props);
    expect(toolbar?.props.publicHref).toBeUndefined();
    const unpublishImpact = findById(lockedNodes, "evt-unpublish-impact");
    expect(textOf(unpublishImpact?.children)).toContain("Students cannot see this event yet");

    // Enter correction mode, edit caption only, open review dialog -> distinct caption change & hidden-term description
    (findButton(lockedNodes, "Correct event")?.onClick as () => void)();
    let view = await renderEditor({
      event: hiddenEvent,
      currentTermId: draftTerm.id,
      allowCorrections: true,
    });
    const captionField = findById(view.nodes, "evt-images-0-caption");
    (captionField?.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "Updated caption for hidden term" },
    });
    view = await renderEditor({
      event: hiddenEvent,
      currentTermId: draftTerm.id,
      allowCorrections: true,
    });
    const form = view.nodes.find((node) => node.type === "form");
    (form?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
      preventDefault: () => undefined,
    });
    view = await renderEditor({
      event: hiddenEvent,
      currentTermId: draftTerm.id,
      allowCorrections: true,
    });
    const reviewDialog = view.nodes.find((node) => node.type === "DialogView");
    expect(reviewDialog?.props.id).toBe("review");
    expect(String(reviewDialog?.props.description)).toContain("draft term");
    const reviewBody = view.nodes.find((node) => "changes" in node.props);
    expect(reviewBody?.props.changes).toEqual([
      {
        label: "Image 1 caption",
        from: "Opening session",
        to: "Updated caption for hidden term",
      },
    ]);
  });

  it("handles dirty A -> incoming B -> Keep editing / Discard without restoring stale A", async () => {
    const eventA: AdminEvent = {
      ...sampleEvent,
      published: false,
      summary: "Summary A",
      updatedAt: "2026-10-04T00:00:00.000Z",
    };
    const eventB: AdminEvent = {
      ...eventA,
      summary: "Summary B from server",
      updatedAt: "2026-10-04T01:00:00.000Z",
    };

    let view = await renderEditor({ event: eventA });
    const summaryInput = findById(view.nodes, "evt-summary");
    (summaryInput?.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "Unsaved user draft" },
    });
    view = await renderEditor({ event: eventA });
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Unsaved user draft");

    // Incoming B arrives while dirty -> draft preserved, B kept available
    view = await renderEditor({ event: eventB });
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Unsaved user draft");
    expect(
      view.nodes.some((node) => node.props["data-incoming-event-version"] === eventB.updatedAt),
    ).toBe(true);

    // Ordinary typing keeps incoming B banner visible
    (findById(view.nodes, "evt-summary")?.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "Unsaved user draft edited again" },
    });
    view = await renderEditor({ event: eventB });
    expect(
      view.nodes.some((node) => node.props["data-incoming-event-version"] === eventB.updatedAt),
    ).toBe(true);

    // Discard -> Keep editing preserves unsaved draft AND queued B
    (findButton(view.nodes, "Discard")?.onClick as () => void)();
    view = await renderEditor({ event: eventB });
    expect(view.nodes.find((node) => node.type === "DialogView")?.props.id).toBe("discard");
    (findButton(view.nodes, "Keep editing")?.onClick as () => void)();
    view = await renderEditor({ event: eventB });
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Unsaved user draft edited again");
    expect(
      view.nodes.some((node) => node.props["data-incoming-event-version"] === eventB.updatedAt),
    ).toBe(true);

    // Discard -> Discard adopts incoming B (never stale A)
    (findButton(view.nodes, "Discard")?.onClick as () => void)();
    view = await renderEditor({ event: eventB });
    const confirmDiscardBtn = view.nodes
      .filter((node) => textOf(node.props.children).trim() === "Discard")
      .find((node) => node.props.variant === "danger");
    (confirmDiscardBtn?.props.onClick as () => void)();
    await harness.flush();
    view = await renderEditor({ event: eventB });
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Summary B from server");
    expect(view.nodes.some((node) => node.props["data-incoming-event-version"] !== undefined)).toBe(
      false,
    );
  });

  it("preserves active upload and open Unpublish reason dialog when incoming B arrives", async () => {
    const eventA: AdminEvent = {
      ...sampleEvent,
      published: true,
      updatedAt: "2026-10-04T00:00:00.000Z",
    };
    const eventB: AdminEvent = {
      ...eventA,
      summary: "Updated while dialog open",
      updatedAt: "2026-10-04T01:00:00.000Z",
    };

    // Open Unpublish dialog (while !dirty) -> incoming B must queue and keep dialog open
    let view = await renderEditor({ event: eventA });
    (findButton(view.nodes, "Unpublish event")?.onClick as () => void)();
    view = await renderEditor({ event: eventA });
    expect(view.nodes.find((node) => node.type === "DialogView")?.props.id).toBe("unpublish");

    view = await renderEditor({ event: eventB });
    expect(view.nodes.find((node) => node.type === "DialogView")?.props.id).toBe("unpublish");
    expect(
      view.nodes.some((node) => node.props["data-incoming-event-version"] === eventB.updatedAt),
    ).toBe(true);

    // Active upload while !dirty -> incoming B must queue without resetting upload
    harness.reset();
    const draftA: AdminEvent = { ...eventA, published: false };
    const draftB: AdminEvent = { ...eventB, published: false };
    harness.state.uploading = true;
    await renderEditor({ event: draftA });
    view = await renderEditor({ event: draftB });
    expect(findById(view.nodes, "evt-summary")?.value).toBe(draftA.summary);
    expect(
      view.nodes.some((node) => node.props["data-incoming-event-version"] === draftB.updatedAt),
    ).toBe(true);
  });

  it("never reverts a freshly saved response back to old props", async () => {
    const eventA: AdminEvent = {
      ...sampleEvent,
      published: false,
      summary: "Original summary A",
      updatedAt: "2026-10-04T00:00:00.000Z",
    };
    const savedB: AdminEvent = {
      ...eventA,
      summary: "Freshly saved summary B",
      updatedAt: "2026-10-04T01:00:00.000Z",
    };
    const olderProp: AdminEvent = {
      ...eventA,
      summary: "Even older prop",
      updatedAt: "2026-10-03T22:00:00.000Z",
    };

    harness.state.updateEventAction.mockResolvedValueOnce({
      ok: true,
      mode: "sandbox",
      data: savedB,
    });

    let view = await renderEditor({ event: eventA });
    (findById(view.nodes, "evt-summary")?.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "Freshly saved summary B" },
    });
    view = await renderEditor({ event: eventA });
    const form = view.nodes.find((node) => node.type === "form");
    (form?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
      preventDefault: () => undefined,
    });
    await harness.flush();

    // Parent re-renders with stale A and even older prop -> freshly saved B stays intact
    view = await renderEditor({ event: eventA });
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Freshly saved summary B");
    view = await renderEditor({ event: olderProp });
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Freshly saved summary B");
    expect(view.nodes.some((node) => node.props["data-incoming-event-version"] !== undefined)).toBe(
      false,
    );
  });

  it("keeps genuine conflict recovery visible across typing and recovers after a reload failure", async () => {
    const eventA: AdminEvent = {
      ...sampleEvent,
      published: false,
      summary: "Summary A",
      updatedAt: "2026-10-04T00:00:00.000Z",
    };
    const serverLatest: AdminEvent = {
      ...eventA,
      summary: "Server latest summary",
      updatedAt: "2026-10-04T02:00:00.000Z",
    };

    harness.state.updateEventAction.mockResolvedValueOnce({
      ok: false,
      error: { code: "conflict", message: "Someone changed this item. Reload and review." },
    });

    let view = await renderEditor({ event: eventA });
    (findById(view.nodes, "evt-summary")?.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "My unsaved draft" },
    });
    view = await renderEditor({ event: eventA });
    const form = view.nodes.find((node) => node.type === "form");
    (form?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
      preventDefault: () => undefined,
    });
    await harness.flush();

    view = await renderEditor({ event: eventA });
    expect(view.nodes.some((node) => node.props["data-event-recovery"] === "reload")).toBe(true);

    // Ordinary typing must NOT clear the conflict or hide Reload
    (findById(view.nodes, "evt-summary")?.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "My unsaved draft with extra typing" },
    });
    view = await renderEditor({ event: eventA });
    expect(view.nodes.some((node) => node.props["data-event-recovery"] === "reload")).toBe(true);

    // Reload fails first -> dialog stays open with error and draft stays preserved
    (findButton(view.nodes, "Reload")?.onClick as () => void)();
    view = await renderEditor({ event: eventA });
    harness.state.loadEventAction.mockRejectedValueOnce(new Error("Network dropped"));
    const dialogReloadBtn = view.nodes
      .filter((node) => textOf(node.props.children).trim() === "Reload")
      .find((node) => node.props.variant === "danger");
    (dialogReloadBtn?.props.onClick as () => void)();
    await harness.flush();

    view = await renderEditor({ event: eventA });
    const reloadDialog = view.nodes.find((node) => node.type === "DialogView");
    expect(reloadDialog?.props.id).toBe("reload");
    expect(textOf(reloadDialog?.props.body)).toContain("connection was interrupted");
    expect(findById(view.nodes, "evt-summary")?.value).toBe("My unsaved draft with extra typing");

    // Second Reload succeeds -> adopts server latest and clears conflict recovery
    harness.state.loadEventAction.mockResolvedValueOnce({
      ok: true,
      mode: "sandbox",
      data: serverLatest,
    });
    const retryReloadBtn = view.nodes
      .filter((node) => textOf(node.props.children).trim() === "Reload")
      .find((node) => node.props.variant === "danger");
    (retryReloadBtn?.props.onClick as () => void)();
    await harness.flush();

    view = await renderEditor({ event: eventA });
    expect(view.nodes.find((node) => node.type === "DialogView")).toBeUndefined();
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Server latest summary");
    expect(view.nodes.some((node) => node.props["data-event-recovery"] !== undefined)).toBe(false);
  });

  it("handles unknown create results (mutationApplied and network drop) with saved===null, safe lookup tab, and explicit review before retry", async () => {
    for (const outcome of ["mutationApplied", "networkDrop"] as const) {
      harness.reset();
      let view = await renderEditor({ event: null });
      const fill = (id: string, value: string) => {
        (findById(view.nodes, id)?.onChange as (e: { target: { value: string } }) => void)({
          target: { value },
        });
      };
      fill("evt-title", "Council Summit");
      view = await renderEditor({ event: null });
      fill("evt-slug", "council-summit");
      fill("evt-date", "2026-10-04");
      fill("evt-location", "FTE Hall");
      fill("evt-summary", "Preserve this new event draft across unknown results.");
      view = await renderEditor({ event: null });

      if (outcome === "mutationApplied") {
        harness.state.createEventAction.mockResolvedValueOnce({
          ok: false,
          error: {
            code: "upstream_error",
            message: "The event result could not be verified. Reload and review.",
            mutationApplied: true,
          },
        });
      } else {
        harness.state.createEventAction.mockRejectedValueOnce(new Error("Failed to fetch"));
      }

      const form = view.nodes.find((node) => node.type === "form");
      (form?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
        preventDefault: () => undefined,
      });
      await harness.flush();
      view = await renderEditor({ event: null });

      // Never automatically resubmits, never states write failed, preserves draft
      expect(harness.state.createEventAction).toHaveBeenCalledTimes(1);
      const recoveryBanner = view.nodes.find(
        (node) => node.props["data-event-recovery"] === "create-unknown",
      );
      expect(recoveryBanner).toBeDefined();
      const recoveryText = textOf(recoveryBanner?.props.children);
      expect(recoveryText).toContain(
        outcome === "mutationApplied"
          ? UNKNOWN_CREATE_MUTATION_APPLIED_MESSAGE
          : UNKNOWN_CREATE_NETWORK_MESSAGE,
      );
      expect(recoveryText.toLowerCase()).not.toContain("did not save");
      expect(recoveryText.toLowerCase()).not.toContain("failed");
      expect(findById(view.nodes, "evt-summary")?.value).toBe(
        "Preserve this new event draft across unknown results.",
      );

      // Separate-tab reconciliation link filtered by slug + term
      const lookupLink = view.nodes.find(
        (node) =>
          node.type === "a" &&
          textOf(node.props.children).includes("Check Events list (opens in new tab)"),
      );
      expect(lookupLink?.props).toMatchObject({
        href: "/admin/events?q=council-summit&term=TERM-2026-2027-FIRST",
        target: "_blank",
        rel: "noopener noreferrer",
      });

      // Blind duplicate create is blocked until explicit user review (stale and fresh handlers, even across ordinary typing)
      const blockedSubmit = findButton(view.nodes, "Retry save draft");
      expect(blockedSubmit?.disabled).toBe(true);
      (form?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
        preventDefault: () => undefined,
      });
      const currentForm = view.nodes.find((node) => node.type === "form");
      (currentForm?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
        preventDefault: () => undefined,
      });
      await harness.flush();
      expect(harness.state.createEventAction).toHaveBeenCalledTimes(1);

      fill("evt-summary", "Still preserved after ordinary typing.");
      view = await renderEditor({ event: null });
      expect(
        view.nodes.some((node) => node.props["data-event-recovery"] === "create-unknown"),
      ).toBe(true);
      expect(findButton(view.nodes, "Retry save draft")?.disabled).toBe(true);

      // After explicit review confirmation, user can deliberately retry create
      const confirmCheckbox = view.nodes.find(
        (node) => node.type === "input" && node.props.type === "checkbox",
      );
      (confirmCheckbox?.props.onChange as (e: { target: { checked: boolean } }) => void)({
        target: { checked: true },
      });
      view = await renderEditor({ event: null });
      expect(findButton(view.nodes, "Retry save draft")?.disabled).toBe(false);

      harness.state.createEventAction.mockResolvedValueOnce({
        ok: true,
        mode: "sandbox",
        data: { ...sampleEvent, id: "EVT-CREATED-1", published: false },
      });
      const retryForm = view.nodes.find((node) => node.type === "form");
      (retryForm?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
        preventDefault: () => undefined,
      });
      await harness.flush();
      expect(harness.state.createEventAction).toHaveBeenCalledTimes(2);
      expect(harness.state.routerReplace).toHaveBeenCalledWith("/admin/events/EVT-CREATED-1/edit");
    }
  });

  it("never claims write failed on update/publish network drop and preserves NEXT_REDIRECT", async () => {
    const draftEvent: AdminEvent = { ...sampleEvent, published: false };
    let view = await renderEditor({ event: draftEvent });

    // Update network drop -> unknown-outcome Reload recovery, never says "did not save"
    (findById(view.nodes, "evt-summary")?.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "Edited before network drop" },
    });
    view = await renderEditor({ event: draftEvent });
    harness.state.updateEventAction.mockRejectedValueOnce(new Error("Connection reset"));
    const form = view.nodes.find((node) => node.type === "form");
    (form?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
      preventDefault: () => undefined,
    });
    await harness.flush();
    view = await renderEditor({ event: draftEvent });
    const updateRecovery = view.nodes.find(
      (node) => node.props["data-event-recovery"] === "reload",
    );
    expect(textOf(updateRecovery?.props.children)).toContain(UNKNOWN_UPDATE_NETWORK_MESSAGE);
    expect(textOf(updateRecovery?.props.children).toLowerCase()).not.toContain("did not save");
    expect(findButton(view.nodes, "Reload")).toBeDefined();

    // Publish network drop -> unknown-outcome Reload recovery, never says "did not save"
    harness.reset();
    view = await renderEditor({ event: draftEvent });
    harness.state.setEventPublishedAction.mockRejectedValueOnce(new Error("Connection reset"));
    (findButton(view.nodes, "Publish event")?.onClick as () => void)();
    await harness.flush();
    view = await renderEditor({ event: draftEvent });
    const publishRecovery = view.nodes.find(
      (node) => node.props["data-event-recovery"] === "reload",
    );
    expect(textOf(publishRecovery?.props.children)).toContain(UNKNOWN_PUBLISH_NETWORK_MESSAGE);
    expect(textOf(publishRecovery?.props.children).toLowerCase()).not.toContain("did not save");

    // NEXT_REDIRECT propagates cleanly without setting unknown-result recovery
    harness.reset();
    const redirectErr = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/access;307;",
    });
    harness.state.setEventPublishedAction.mockRejectedValueOnce(redirectErr);
    view = await renderEditor({ event: draftEvent });
    (findButton(view.nodes, "Publish event")?.onClick as () => void)();
    const settled = await Promise.allSettled(harness.state.pendingPromises.splice(0));
    expect(settled[0]).toMatchObject({ status: "rejected", reason: redirectErr });
    view = await renderEditor({ event: draftEvent });
    expect(view.nodes.some((node) => node.props["data-event-recovery"] !== undefined)).toBe(false);
  });

  function editSummary(nodes: Array<{ type: unknown; props: NodeProps }>, value: string) {
    (findById(nodes, "evt-summary")?.onChange as (e: { target: { value: string } }) => void)({
      target: { value },
    });
  }

  function submitForm(nodes: Array<{ type: unknown; props: NodeProps }>) {
    const form = nodes.find((node) => node.type === "form");
    (form?.props.onSubmit as (e: { preventDefault: () => void }) => void)({
      preventDefault: () => undefined,
    });
  }

  it("blocks a second update dispatch after an unknown result until Reload, and keeps known failures retryable", async () => {
    const draftEvent: AdminEvent = { ...sampleEvent, published: false };
    const serverLatest: AdminEvent = {
      ...draftEvent,
      summary: "Server latest summary",
      updatedAt: "2026-10-04T03:00:00.000Z",
    };
    let view = await renderEditor({ event: draftEvent });
    editSummary(view.nodes, "Edited before network drop");
    view = await renderEditor({ event: draftEvent });
    harness.state.updateEventAction.mockRejectedValueOnce(new Error("Connection reset"));
    submitForm(view.nodes);
    await harness.flush();

    view = await renderEditor({ event: draftEvent });
    expect(harness.state.updateEventAction).toHaveBeenCalledTimes(1);
    expect(findButton(view.nodes, "Save changes")?.disabled).toBe(true);
    expect(textOf(findById(view.nodes, "evt-save-prerequisite")?.children)).toBe(
      "Reload the latest saved event before saving again.",
    );

    editSummary(view.nodes, "Edited again before Reload");
    view = await renderEditor({ event: draftEvent });
    submitForm(view.nodes);
    await harness.flush();
    expect(harness.state.updateEventAction).toHaveBeenCalledTimes(1);
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Edited again before Reload");

    (findButton(view.nodes, "Reload")?.onClick as () => void)();
    view = await renderEditor({ event: draftEvent });
    harness.state.loadEventAction.mockResolvedValueOnce({
      ok: true,
      mode: "sandbox",
      data: serverLatest,
    });
    (
      view.nodes
        .filter((node) => textOf(node.props.children).trim() === "Reload")
        .find((node) => node.props.variant === "danger")?.props.onClick as () => void
    )();
    await harness.flush();

    view = await renderEditor({ event: draftEvent });
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Server latest summary");
    editSummary(view.nodes, "Retry after Reload");
    view = await renderEditor({ event: draftEvent });
    expect(findButton(view.nodes, "Save changes")?.disabled).toBe(false);

    harness.state.updateEventAction.mockResolvedValueOnce({
      ok: false,
      error: { code: "validation_error", message: "Check the summary and try again." },
    });
    submitForm(view.nodes);
    await harness.flush();
    view = await renderEditor({ event: draftEvent });
    expect(harness.state.updateEventAction).toHaveBeenCalledTimes(2);
    expect((harness.state.updateEventAction.mock.calls[1]?.[1] as FormData).get("version")).toBe(
      serverLatest.updatedAt,
    );
    expect(findButton(view.nodes, "Save changes")?.disabled).toBe(false);

    harness.state.updateEventAction.mockResolvedValueOnce({
      ok: true,
      mode: "sandbox",
      data: {
        ...serverLatest,
        summary: "Retry after Reload",
        updatedAt: "2026-10-04T04:00:00.000Z",
      },
    });
    submitForm(view.nodes);
    await harness.flush();
    view = await renderEditor({ event: draftEvent });
    expect(harness.state.updateEventAction).toHaveBeenCalledTimes(3);
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Retry after Reload");
  });

  it("blocks a stale review dialog from re-dispatching a correction after an unknown result", async () => {
    let view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    (findButton(view.nodes, "Correct event")?.onClick as () => void)();
    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    const captionField = findById(view.nodes, "evt-images-0-caption");
    (captionField?.onChange as (e: { target: { value: string } }) => void)({
      target: { value: "Corrected caption" },
    });
    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    submitForm(view.nodes);
    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    const onSave = view.nodes.find((node) => "changes" in node.props)?.props.onSave as (
      reason: string,
    ) => Promise<void>;
    harness.state.updateEventAction.mockRejectedValueOnce(new Error("Connection reset"));
    await expect(onSave("Fix the caption typo")).rejects.toThrow(UNKNOWN_UPDATE_NETWORK_MESSAGE);
    await expect(onSave("Fix the caption typo")).rejects.toThrow(
      "Reload the latest saved event before saving again.",
    );
    expect(harness.state.updateEventAction).toHaveBeenCalledTimes(1);

    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    expect(view.nodes.find((node) => node.type === "DialogView")?.props.id).toBe("review");
    expect(findButton(view.nodes, "Save correction")?.disabled).toBe(true);
    expect(findById(view.nodes, "evt-images-0-caption")?.value).toBe("Corrected caption");
  });

  it("clears one image upload without resetting another image's upload state", async () => {
    const twoImageEvent: AdminEvent = {
      ...sampleEvent,
      published: false,
      images: [
        sampleEvent.images[0]!,
        { src: "/images/projects/second.jpg", alt: "Second photo", caption: "", isCover: false },
      ],
    };
    const uploadKeys = (tree: unknown) => {
      const keys: Record<string, unknown> = {};
      const walk = (node: unknown) => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (!node || typeof node !== "object" || !("props" in node)) return;
        const element = node as { key?: unknown; props: NodeProps };
        const id = element.props.id;
        if (typeof id === "string" && /^evt-images-\d+-src$/.test(id)) keys[id] = element.key;
        walk(element.props.children);
      };
      walk(tree);
      return keys;
    };

    let view = await renderEditor({ event: twoImageEvent });
    (findById(view.nodes, "evt-images-0-src")?.onChange as (src: string) => void)(
      "/images/projects/replacement.jpg",
    );
    view = await renderEditor({ event: twoImageEvent });
    const before = uploadKeys(view.tree);
    expect(Object.keys(before)).toHaveLength(2);

    (
      view.nodes.find((node) => node.props["aria-label"] === "Clear file for image 1")?.props
        .onClick as () => void
    )();
    view = await renderEditor({ event: twoImageEvent });
    const afterClear = uploadKeys(view.tree);
    expect(afterClear["evt-images-0-src"]).not.toBe(before["evt-images-0-src"]);
    expect(afterClear["evt-images-1-src"]).toBe(before["evt-images-1-src"]);
    expect(view.nodes.find((node) => node.props.id === "evt-images-0-src")).toBeDefined();
    expect(harness.state.toast).toHaveBeenCalledWith("New file cleared from the draft.");

    editSummary(view.nodes, "Dirty before discard");
    view = await renderEditor({ event: twoImageEvent });
    (findButton(view.nodes, "Discard")?.onClick as () => void)();
    view = await renderEditor({ event: twoImageEvent });
    (
      view.nodes
        .filter((node) => textOf(node.props.children).trim() === "Discard")
        .find((node) => node.props.variant === "danger")?.props.onClick as () => void
    )();
    await harness.flush();
    view = await renderEditor({ event: twoImageEvent });
    const afterDiscard = uploadKeys(view.tree);
    expect(afterDiscard["evt-images-0-src"]).not.toBe(afterClear["evt-images-0-src"]);
    expect(afterDiscard["evt-images-1-src"]).not.toBe(afterClear["evt-images-1-src"]);

    // Validation upload errors stay row-specific when another row uploads or clears its file
    harness.reset();
    const emptyTwoImages: AdminEvent = {
      ...twoImageEvent,
      images: [
        { src: "", alt: "First photo", caption: "", isCover: true },
        { src: "", alt: "Second photo", caption: "", isCover: false },
      ],
    };
    view = await renderEditor({ event: emptyTwoImages });
    editSummary(view.nodes, "Trigger validation on both image rows");
    view = await renderEditor({ event: emptyTwoImages });
    submitForm(view.nodes);
    view = await renderEditor({ event: emptyTwoImages });
    expect(findById(view.nodes, "evt-images-0-src")?.error).toBe(
      "Upload an image or remove this entry.",
    );
    expect(findById(view.nodes, "evt-images-1-src")?.error).toBe(
      "Upload an image or remove this entry.",
    );

    (findById(view.nodes, "evt-images-0-src")?.onChange as (src: string) => void)(
      "/images/projects/replacement.jpg",
    );
    view = await renderEditor({ event: emptyTwoImages });
    expect(findById(view.nodes, "evt-images-0-src")?.error).toBeUndefined();
    expect(findById(view.nodes, "evt-images-1-src")?.error).toBe(
      "Upload an image or remove this entry.",
    );

    (
      view.nodes.find((node) => node.props["aria-label"] === "Clear file for image 1")?.props
        .onClick as () => void
    )();
    view = await renderEditor({ event: emptyTwoImages });
    expect(findById(view.nodes, "evt-images-1-src")?.error).toBe(
      "Upload an image or remove this entry.",
    );
  });

  it("prevents Discard, queued incoming props, and prop refreshes from circumventing reload recovery", async () => {
    const eventA: AdminEvent = {
      ...sampleEvent,
      published: false,
      summary: "Summary A",
      updatedAt: "2026-10-04T00:00:00.000Z",
    };
    const eventB: AdminEvent = {
      ...eventA,
      summary: "Summary B from prop",
      updatedAt: "2026-10-04T01:00:00.000Z",
    };
    const serverLatest: AdminEvent = {
      ...eventA,
      summary: "Authoritative server reload",
      updatedAt: "2026-10-04T03:00:00.000Z",
    };

    // Case A: dirty A -> incoming B queued -> unknown update -> Discard must NOT adopt B or clear reload recovery
    let view = await renderEditor({ event: eventA });
    editSummary(view.nodes, "Edited before incoming and drop");
    view = await renderEditor({ event: eventA });
    view = await renderEditor({ event: eventB });
    expect(
      view.nodes.some((node) => node.props["data-incoming-event-version"] === eventB.updatedAt),
    ).toBe(true);

    harness.state.updateEventAction.mockRejectedValueOnce(new Error("Connection reset"));
    submitForm(view.nodes);
    await harness.flush();
    view = await renderEditor({ event: eventB });
    expect(view.nodes.some((node) => node.props["data-event-recovery"] === "reload")).toBe(true);
    expect(findButton(view.nodes, "Load latest version")?.disabled).toBe(true);

    (findButton(view.nodes, "Discard")?.onClick as () => void)();
    view = await renderEditor({ event: eventB });
    (
      view.nodes
        .filter((node) => textOf(node.props.children).trim() === "Discard")
        .find((node) => node.props.variant === "danger")?.props.onClick as () => void
    )();
    await harness.flush();
    view = await renderEditor({ event: eventB });

    expect(view.nodes.some((node) => node.props["data-event-recovery"] === "reload")).toBe(true);
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Summary A");
    expect(findButton(view.nodes, "Publish event")?.disabled).toBe(true);
    expect(
      view.nodes.find(
        (node) => "returnHref" in node.props && node.props.returnHref === "/admin/events",
      )?.props.disabled,
    ).toBe(true);

    editSummary(view.nodes, "Attempt retry after Discard without Reload");
    view = await renderEditor({ event: eventB });
    expect(findButton(view.nodes, "Save changes")?.disabled).toBe(true);
    submitForm(view.nodes);
    await harness.flush();
    expect(harness.state.updateEventAction).toHaveBeenCalledTimes(1);

    // Explicit Reload via loadEventAction clears recovery and allows saving again
    (findButton(view.nodes, "Reload")?.onClick as () => void)();
    view = await renderEditor({ event: eventB });
    harness.state.loadEventAction.mockResolvedValueOnce({
      ok: true,
      mode: "sandbox",
      data: serverLatest,
    });
    (
      view.nodes
        .filter((node) => textOf(node.props.children).trim() === "Reload")
        .find((node) => node.props.variant === "danger")?.props.onClick as () => void
    )();
    await harness.flush();
    view = await renderEditor({ event: eventB });
    expect(view.nodes.some((node) => node.props["data-event-recovery"] !== undefined)).toBe(false);
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Authoritative server reload");
    expect(findButton(view.nodes, "Publish event")?.disabled).toBe(false);

    // Case B: Discard with no incomingEvent -> later prop B must queue instead of auto-adopting over reload recovery
    harness.reset();
    view = await renderEditor({ event: eventA });
    editSummary(view.nodes, "Edited before drop without incoming");
    view = await renderEditor({ event: eventA });
    harness.state.updateEventAction.mockRejectedValueOnce(new Error("Connection reset"));
    submitForm(view.nodes);
    await harness.flush();
    view = await renderEditor({ event: eventA });

    (findButton(view.nodes, "Discard")?.onClick as () => void)();
    view = await renderEditor({ event: eventA });
    (
      view.nodes
        .filter((node) => textOf(node.props.children).trim() === "Discard")
        .find((node) => node.props.variant === "danger")?.props.onClick as () => void
    )();
    await harness.flush();
    view = await renderEditor({ event: eventB });

    expect(view.nodes.some((node) => node.props["data-event-recovery"] === "reload")).toBe(true);
    expect(findById(view.nodes, "evt-summary")?.value).toBe("Summary A");
    expect(findButton(view.nodes, "Publish event")?.disabled).toBe(true);
  });

  it("blocks repeated publish and unpublish dispatches after an unknown result until Reload", async () => {
    const draftEvent: AdminEvent = { ...sampleEvent, published: false };
    let view = await renderEditor({ event: draftEvent });

    harness.state.setEventPublishedAction.mockRejectedValueOnce(new Error("Connection reset"));
    (findButton(view.nodes, "Publish event")?.onClick as () => void)();
    await harness.flush();
    view = await renderEditor({ event: draftEvent });

    expect(harness.state.setEventPublishedAction).toHaveBeenCalledTimes(1);
    expect(findButton(view.nodes, "Publish event")?.disabled).toBe(true);
    expect(textOf(findById(view.nodes, "evt-publish-reload")?.children)).toBe(
      "Reload the latest saved event before changing publication.",
    );
    (findButton(view.nodes, "Publish event")?.onClick as () => void)();
    await harness.flush();
    expect(harness.state.setEventPublishedAction).toHaveBeenCalledTimes(1);

    // Published event: stale ReasonForm onSave in open Unpublish dialog must not re-dispatch
    harness.reset();
    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    (findButton(view.nodes, "Unpublish event")?.onClick as () => void)();
    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    const reasonForm = view.nodes.find((node) => "onValidChange" in node.props);
    (reasonForm?.props.onValidChange as (valid: boolean) => void)(true);
    const onUnpublish = reasonForm?.props.onSave as (reason: string) => Promise<void>;

    harness.state.setEventPublishedAction.mockRejectedValueOnce(new Error("Connection reset"));
    await expect(onUnpublish("Withdraw outdated schedule")).rejects.toThrow(
      UNKNOWN_PUBLISH_NETWORK_MESSAGE,
    );
    await expect(onUnpublish("Withdraw outdated schedule")).rejects.toThrow(
      "Reload the latest saved event before changing publication.",
    );
    expect(harness.state.setEventPublishedAction).toHaveBeenCalledTimes(1);

    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    expect(view.nodes.find((node) => node.type === "DialogView")?.props.id).toBe("unpublish");
    expect(
      view.nodes
        .filter((node) => textOf(node.props.children).trim() === "Unpublish event")
        .find((node) => node.props.form === "event-reason-form")?.props.disabled,
    ).toBe(true);
  });

  it("protects published unpublish reason across partial, nested reload, and return", async () => {
    type HookSlot = { states: unknown[]; refs: Array<{ current: unknown }> };
    const changeReason = (nodes: Array<{ type: unknown; props: NodeProps }>, value: string) => {
      (findById(nodes, "evt-reason")?.onChange as (e: { target: { value: string } }) => void)({
        target: { value },
      });
    };
    const renderReasonForm = (
      element: { type: (props: NodeProps) => unknown; props: NodeProps },
      slot: HookSlot,
    ) => {
      const savedStates = harness.state.states;
      const savedRefs = harness.state.refs;
      const beforeGuardCount = harness.state.unsavedGuard.mock.calls.length;
      let tree: unknown;
      try {
        harness.state.states = slot.states;
        harness.state.refs = slot.refs;
        for (let pass = 0; pass < 10; pass += 1) {
          harness.state.stateIndex = 0;
          harness.state.refIndex = 0;
          harness.state.rendering = true;
          harness.state.updatedDuringRender = false;
          tree = element.type(element.props);
          harness.state.rendering = false;
          if (!harness.state.updatedDuringRender) break;
        }
      } finally {
        harness.state.states = savedStates;
        harness.state.refs = savedRefs;
      }
      const guardCalls = harness.state.unsavedGuard.mock.calls
        .slice(beforeGuardCount)
        .map((call) => call[0]);
      return { nodes: collectElements(tree), guardCalls };
    };

    const nextVersion: AdminEvent = {
      ...sampleEvent,
      summary: "Updated on server while nested reload open",
      updatedAt: "2026-10-04T01:00:00.000Z",
    };

    // Clean published event starts unguarded; opening Unpublish mounts ReasonForm unguarded
    let view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    expect(harness.state.unsavedGuard).toHaveBeenLastCalledWith(false);
    (findButton(view.nodes, "Unpublish event")?.onClick as () => void)();
    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    const unpublishElement = harness.state.dialogStack[0]?.body as {
      type: (props: NodeProps) => unknown;
      props: NodeProps;
    };
    const slot: HookSlot = { states: [], refs: [] };

    let reasonView = renderReasonForm(unpublishElement, slot);
    expect(reasonView.guardCalls).toEqual([false]);

    // Whitespace-only reason remains unguarded
    changeReason(reasonView.nodes, "   \t\n ");
    reasonView = renderReasonForm(unpublishElement, slot);
    expect(reasonView.guardCalls).toEqual([false]);

    // Partial reason (<10 chars) activates the unsaved guard even while submit stays disabled
    changeReason(reasonView.nodes, "short");
    reasonView = renderReasonForm(unpublishElement, slot);
    expect(reasonView.guardCalls).toEqual([true]);

    // Clearing back to blank releases the guard
    changeReason(reasonView.nodes, "   ");
    reasonView = renderReasonForm(unpublishElement, slot);
    expect(reasonView.guardCalls).toEqual([false]);

    // Valid reason activates the guard and survives failed submit -> nested reload -> Keep editing
    changeReason(reasonView.nodes, "Withdraw outdated schedule");
    reasonView = renderReasonForm(unpublishElement, slot);
    expect(reasonView.guardCalls).toEqual([true]);

    harness.state.setEventPublishedAction.mockRejectedValueOnce(new Error("Connection reset"));
    const reasonForm = reasonView.nodes.find((node) => node.type === "form");
    await (reasonForm?.props.onSubmit as (e: { preventDefault: () => void }) => Promise<void>)({
      preventDefault: () => undefined,
    });
    view = await renderEditor({ event: sampleEvent, allowCorrections: true });
    const headerReloadBtn = view.nodes
      .filter((node) => textOf(node.props.children).trim() === "Reload")
      .find((node) => node.props.variant === "secondary");
    (headerReloadBtn?.props.onClick as () => void)();
    view = await renderEditor({ event: nextVersion, allowCorrections: true });
    expect(harness.state.dialogStack.map((entry) => entry.id)).toEqual(["unpublish", "reload"]);
    const queuedIncoming = view.nodes.some(
      (node) => node.props["data-incoming-event-version"] === nextVersion.updatedAt,
    );
    expect(queuedIncoming).toBe(true);
    reasonView = renderReasonForm(unpublishElement, slot);
    expect(findById(reasonView.nodes, "evt-reason")?.value).toBe("Withdraw outdated schedule");
    expect(reasonView.guardCalls).toEqual([true]);

    // Failed nested reload keeps stack and reason guard intact; Keep editing returns to unpublish
    harness.state.loadEventAction.mockRejectedValueOnce(new Error("Network dropped"));
    const dangerReloadBtn = view.nodes
      .filter((node) => textOf(node.props.children).trim() === "Reload")
      .find((node) => node.props.variant === "danger");
    (dangerReloadBtn?.props.onClick as () => void)();
    await harness.flush();
    view = await renderEditor({ event: nextVersion, allowCorrections: true });
    expect(harness.state.dialogStack.map((entry) => entry.id)).toEqual(["unpublish", "reload"]);
    reasonView = renderReasonForm(unpublishElement, slot);
    expect(reasonView.guardCalls).toEqual([true]);

    (findButton(view.nodes, "Keep editing")?.onClick as () => void)();
    view = await renderEditor({ event: nextVersion, allowCorrections: true });
    expect(harness.state.dialogStack.map((entry) => entry.id)).toEqual(["unpublish"]);
    reasonView = renderReasonForm(unpublishElement, slot);
    expect(findById(reasonView.nodes, "evt-reason")?.value).toBe("Withdraw outdated schedule");
    expect(reasonView.guardCalls).toEqual([true]);

    // Successful nested reload clears the stack so ReasonForm unmounts and editor stays unguarded
    const reopenReloadBtn = view.nodes
      .filter((node) => textOf(node.props.children).trim() === "Reload")
      .find((node) => node.props.variant === "secondary");
    (reopenReloadBtn?.props.onClick as () => void)();
    view = await renderEditor({ event: nextVersion, allowCorrections: true });
    harness.state.loadEventAction.mockResolvedValueOnce({
      ok: true,
      mode: "sandbox",
      data: nextVersion,
    });
    const confirmReloadBtn = view.nodes
      .filter((node) => textOf(node.props.children).trim() === "Reload")
      .find((node) => node.props.variant === "danger");
    (confirmReloadBtn?.props.onClick as () => void)();
    await harness.flush();
    view = await renderEditor({ event: nextVersion, allowCorrections: true });
    expect(harness.state.dialogStack).toHaveLength(0);
    expect(harness.state.unsavedGuard).toHaveBeenLastCalledWith(false);

    // Cancel clears stack (unmounting ReasonForm); success clears stack (unmounting ReasonForm)
    (findButton(view.nodes, "Unpublish event")?.onClick as () => void)();
    view = await renderEditor({ event: nextVersion, allowCorrections: true });
    (findButton(view.nodes, "Cancel")?.onClick as () => void)();
    view = await renderEditor({ event: nextVersion, allowCorrections: true });
    expect(harness.state.dialogStack).toHaveLength(0);
    expect(harness.state.unsavedGuard).toHaveBeenLastCalledWith(false);

    (findButton(view.nodes, "Unpublish event")?.onClick as () => void)();
    view = await renderEditor({ event: nextVersion, allowCorrections: true });
    const freshUnpublish = harness.state.dialogStack[0]?.body as {
      type: (props: NodeProps) => unknown;
      props: NodeProps;
    };
    const freshSlot: HookSlot = { states: [], refs: [] };
    let freshReason = renderReasonForm(freshUnpublish, freshSlot);
    changeReason(freshReason.nodes, "Unpublish verified outdated event");
    freshReason = renderReasonForm(freshUnpublish, freshSlot);
    expect(freshReason.guardCalls).toEqual([true]);

    const unpublished: AdminEvent = {
      ...nextVersion,
      published: false,
      updatedAt: "2026-10-04T02:00:00.000Z",
    };
    harness.state.setEventPublishedAction.mockResolvedValueOnce({
      ok: true,
      mode: "sandbox",
      data: unpublished,
    });
    const freshForm = freshReason.nodes.find((node) => node.type === "form");
    await (freshForm?.props.onSubmit as (e: { preventDefault: () => void }) => Promise<void>)({
      preventDefault: () => undefined,
    });
    view = await renderEditor({ event: unpublished, allowCorrections: true });
    expect(harness.state.dialogStack).toHaveLength(0);
    expect(harness.state.unsavedGuard).toHaveBeenLastCalledWith(false);
  });
});
