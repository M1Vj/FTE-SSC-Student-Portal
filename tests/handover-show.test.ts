import { act, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicPublication } from "@/domain/amount-masking";
import { CURRENT_EVENTS } from "@/domain/events-fixture";
import {
  CURRENT_TERM_SLUG,
  CURRENT_PUBLICATION,
  PUBLIC_TERMS,
  HISTORICAL_TERM_SLUG,
  fixturePublicBoardRepository,
} from "@/domain/public-board-fixture";
import { SamplePreviewProvider } from "@/components/ui/sample-preview";
import { EventHero } from "@/components/public/event-hero";
import { createProjectCarouselMotion } from "@/components/public/project-carousel-motion";
import { ProjectDetails } from "@/components/public/project-details";
import { EventGallery } from "@/components/public/event-gallery";
import { ReferenceProjectsCarousel } from "@/components/public/reference-projects-carousel";
import { OfficerDirectory } from "@/components/public/officer-directory";
import ProjectDetailPage from "../app/(site)/(public-details)/projects/[slug]/page";

const uploads = vi.hoisted(() => vi.fn());
vi.mock("@/components/public/morph-dialog", async (original) => ({
  ...(await original<typeof import("@/components/public/morph-dialog")>()),
  PublicResponsiveDialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? children : null,
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    className,
  }: {
    children: ReactNode;
    href: string;
    className?: string;
  }) => createElement("a", { href, className }, children),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
vi.mock("@/server/admin/document-uploads", () => ({ publicUploadedDocuments: uploads }));
vi.mock("@/components/public/public-site-settings", () => ({
  getRenderedSiteSettings: async () => ({ amountMasking: "off" }),
}));
vi.mock("@/lib/supabase/env", () => ({
  getPublicDataMode: () => "sandbox",
  canUsePublicFixtures: () => true,
}));
vi.mock("@/domain/supabase-board-repository", async () => ({
  publicBoardRepository: (await import("@/domain/public-board-fixture"))
    .fixturePublicBoardRepository,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  uploads.mockReset();
});

const renderStory = async (slug: string, term: string) =>
  renderToStaticMarkup(
    createElement(
      SamplePreviewProvider,
      null,
      await ProjectDetailPage({ params: Promise.resolve({ slug, term }) }),
    ),
  );

describe("public browsing handover", () => {
  it("distinguishes a failed term-scoped upload read from a successful empty one", async () => {
    const story = await fixturePublicBoardRepository.getProjectStory(
      "project-basa",
      CURRENT_TERM_SLUG,
    );
    if (story?.state !== "ready" || !story.project.details) throw Error("Missing story fixture");
    vi.spyOn(fixturePublicBoardRepository, "getProjectStory").mockResolvedValue({
      ...story,
      project: {
        ...story.project,
        details: { ...story.project.details, photos: [], documents: [] },
      },
    });
    uploads.mockRejectedValueOnce(Error("private transport detail")).mockResolvedValueOnce([]);
    const failed = await renderStory(story.project.slug, CURRENT_TERM_SLUG);
    expect(uploads).toHaveBeenCalledWith("projects", {
      termId: story.term.id,
      parentId: story.project.id,
    });
    expect(failed).toContain("Uploaded documents are temporarily unavailable");
    expect(failed).not.toContain("No supporting files are published.");
    expect(failed).not.toContain("private transport detail");
    expect(await renderStory(story.project.slug, CURRENT_TERM_SLUG)).toContain(
      "No supporting files are published.",
    );
  });

  it("keeps historical references and term links without passing a cover off as two photos", async () => {
    uploads.mockResolvedValue([]);
    const historical = await renderStory("peer-tutoring-circles", HISTORICAL_TERM_SLUG);
    expect(historical).toContain("Tutor orientation");
    expect(historical).toContain("Circle session");
    expect(historical).toContain(`/projects?term=${HISTORICAL_TERM_SLUG}`);
    expect(historical).not.toContain("public-project-photo-trigger");
    const current = await renderStory("project-basa", CURRENT_TERM_SLUG);
    expect(current).toContain("project-basa-1.jpg");
    expect(current).toContain("public-project-photo-trigger");
  });

  it("does not borrow numbered evidence from another publication with the same project slug", async () => {
    const story = await fixturePublicBoardRepository.getProjectStory(
      "project-basa",
      CURRENT_TERM_SLUG,
    );
    if (story?.state !== "ready") throw Error("Missing story fixture");
    const markup = renderToStaticMarkup(
      createElement(
        SamplePreviewProvider,
        null,
        createElement(ProjectDetails, { project: story.project, termSlug: HISTORICAL_TERM_SLUG }),
      ),
    );
    expect(markup).not.toContain("project-basa-1.jpg");
  });

  it("skips uploads entirely when the project hides its evidence section", async () => {
    const story = await fixturePublicBoardRepository.getProjectStory(
      "project-basa",
      CURRENT_TERM_SLUG,
    );
    if (story?.state !== "ready" || !story.project.details) throw Error("Missing story fixture");
    vi.spyOn(fixturePublicBoardRepository, "getProjectStory").mockResolvedValue({
      ...story,
      project: {
        ...story.project,
        details: {
          ...story.project.details,
          publicSections: { overview: true, results: true, evidence: false, documents: false },
        },
      },
    });
    const hidden = await renderStory(story.project.slug, CURRENT_TERM_SLUG);
    expect(uploads).not.toHaveBeenCalled();
    expect(hidden).not.toContain("project-evidence-title");
  });

  it("never labels another term's related projects as part of this story", async () => {
    const board = await fixturePublicBoardRepository.getPublicBoard(CURRENT_TERM_SLUG);
    vi.spyOn(fixturePublicBoardRepository, "getPublicBoard").mockResolvedValue(board);
    uploads.mockResolvedValue([]);
    const markup = await renderStory("peer-tutoring-circles", HISTORICAL_TERM_SLUG);
    expect(markup).not.toContain("data-story-related");
    expect(markup).toContain(`data-term="${HISTORICAL_TERM_SLUG}"`);
  });

  it("offers persistent rotation control only for a multi-event hero", () => {
    const hero = (count: number) =>
      renderToStaticMarkup(
        createElement(EventHero, { events: CURRENT_EVENTS.slice(0, count), termSlug: "selected" }),
      );
    expect(hero(2)).toContain("Pause featured events");
    expect(hero(2)).toContain('aria-keyshortcuts="ArrowLeft ArrowRight"');
    for (const count of [0, 1]) {
      expect(hero(count)).not.toContain("Pause featured events");
      expect(hero(count)).not.toContain('aria-roledescription="carousel"');
    }
  });
});

const jsdomModule = process.env.FTE_JSDOM_MODULE;
const term = { ...PUBLIC_TERMS[0], isCurrent: true };
describe.skipIf(!jsdomModule)("mounted public browsing with synthetic layout", () => {
  let win: Window & typeof globalThis;
  let root: import("react-dom/client").Root;
  let reduced: boolean;
  let frame: FrameRequestCallback | undefined;
  const animate = vi.fn(() => ({ finished: Promise.resolve(), cancel() {} }));
  const el = (selector: string) => document.querySelector<HTMLElement>(selector)!;
  const click = async (selector: string) => act(async () => el(selector).click());
  const key = (node: HTMLElement, key: string, altKey = false) =>
    node.dispatchEvent(
      new win.KeyboardEvent("keydown", { key, altKey, bubbles: true, cancelable: true }),
    );

  beforeEach(async () => {
    const { JSDOM } = await import(/* @vite-ignore */ jsdomModule!);
    win = new JSDOM("<!doctype html><div id='app'></div><button id='away'>Outside</button>", {
      url: "https://synthetic.invalid/#officers",
      pretendToBeVisual: true,
    }).window;
    for (const k of [
      "document",
      "HTMLElement",
      "Element",
      "HTMLImageElement",
      "HTMLButtonElement",
      "HTMLDialogElement",
      "CustomEvent",
      "Event",
      "Node",
      "navigator",
    ] as const)
      vi.stubGlobal(k, win[k]);
    vi.stubGlobal("window", win);
    vi.stubGlobal("self", win);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        throw Error("Forbidden network request");
      }),
    );
    reduced = true;
    frame = undefined;
    animate.mockClear();
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
      frame = fn;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("getComputedStyle", win.getComputedStyle.bind(win));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private notify: (entries: { isIntersecting: boolean }[]) => void) {}
        observe() {
          this.notify([{ isIntersecting: true }]);
        }
        disconnect() {}
      },
    );
    Object.defineProperty(win.document, "fonts", { value: new win.EventTarget() });
    win.matchMedia = (query: string) =>
      ({
        matches: reduced && query.includes("reduced-motion"),
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    vi.stubGlobal("matchMedia", win.matchMedia);
    win.HTMLElement.prototype.animate = animate as unknown as HTMLElement["animate"];
    win.HTMLElement.prototype.getBoundingClientRect = () => new win.DOMRect(0, 0, 280, 360);
    win.HTMLElement.prototype.scrollTo = vi.fn();
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { createRoot } = await import("react-dom/client");
    root = createRoot(el("#app"));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    win.close();
  });

  it("keeps a manual pause after leaving the hero and allows manual browsing and resume", async () => {
    reduced = false;
    await act(async () =>
      root.render(createElement(EventHero, { events: CURRENT_EVENTS, termSlug: "selected" })),
    );
    const hero = el("[data-event-hero]");
    expect(hero.dataset.rotating).toBe("true");
    await act(async () => el(".event-hero-position").focus());
    await click(".event-hero-position");
    await act(async () => el("#away").focus());
    expect(hero.dataset.rotating).toBe("false");
    const before = el("#eventTitle").textContent;
    await act(async () => {
      expect(key(hero, "ArrowRight", true)).toBe(true);
    });
    expect(el("#eventTitle").textContent).toBe(before);
    await click("#nextEvent");
    expect(el("#eventTitle").textContent).not.toBe(before);
    expect(hero.dataset.rotating).toBe("false");
    await click('[aria-label^="Resume featured events"]');
    expect(hero.dataset.rotating).toBe("true");
  });

  it("keeps a keyboard selection paused after focus leaves until explicit resume", async () => {
    reduced = false;
    await act(async () =>
      root.render(createElement(EventHero, { events: CURRENT_EVENTS, termSlug: "selected" })),
    );
    const hero = el("[data-event-hero]");
    await act(async () => hero.focus());
    await act(async () => {
      expect(key(hero, "ArrowRight")).toBe(false);
    });
    await act(async () => el("#away").focus());
    expect(el("#eventTitle").textContent).toBe(CURRENT_EVENTS[1].title);
    expect(hero.dataset.rotating).toBe("false");
    await click('[aria-label^="Resume featured events"]');
    expect(hero.dataset.rotating).toBe("true");
  });

  it("holds the reduced-motion deck still through drag and snaps only on release", () => {
    const rail = document.createElement("div");
    const track = rail.appendChild(document.createElement("div"));
    for (let i = 0; i < 6; i++) {
      track.appendChild(document.createElement("article")).dataset.projectIndex = String(i % 2);
    }
    const motion = createProjectCarouselMotion(rail, track, 2, 0, vi.fn());
    try {
      const initial = track.style.transform;
      motion.drag(-200);
      frame?.(0);
      expect(track.style.transform).toBe(initial);
      expect(rail.dataset.moving).toBe("false");
      motion.release(-200, 0, true);
      expect(motion.step()).toBe(0);
      motion.drag(-200);
      motion.release(-200, 0);
      expect(motion.step()).toBe(1);
      expect(track.style.transform).not.toBe(initial);
      expect(animate).not.toHaveBeenCalled();
    } finally {
      motion.dispose();
    }
  });

  it("leaves vertical scrolling native and snaps a reduced-motion swipe one project on release", async () => {
    const projects = publicPublication(CURRENT_PUBLICATION, "off").projects.slice(0, 2);
    await act(async () =>
      root.render(createElement(ReferenceProjectsCarousel, { term, publication: { projects } })),
    );
    const rail = el("#projectRail");
    const track = el(".project-showcase-track");
    const active = () => el('#projectRail [aria-current="true"] .project-card-disclosure');
    const original = active();
    const initial = track.style.transform;
    rail.hasPointerCapture = () => false;
    rail.setPointerCapture = vi.fn();
    const pointer = (type: string, x: number, y: number, time: number) => {
      const event = new win.MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      });
      Object.defineProperties(event, { pointerId: { value: 1 }, timeStamp: { value: time } });
      act(() => void rail.dispatchEvent(event));
      return event.defaultPrevented;
    };

    pointer("pointerdown", 600, 0, 0);
    expect(pointer("pointermove", 560, 90, 100)).toBe(false);
    pointer("pointerup", 560, 90, 120);
    expect(rail.setPointerCapture).not.toHaveBeenCalled();
    expect(active()).toBe(original);

    pointer("pointerdown", 600, 0, 150);
    expect(pointer("pointermove", 390, 5, 200)).toBe(true);
    pointer("pointercancel", 390, 5, 220);
    expect(active()).toBe(original);

    // Even a slow drag across two card widths must not wrap back to the same project.
    original.focus();
    pointer("pointerdown", 600, 0, 250);
    expect(pointer("pointermove", 40, 5, 1800)).toBe(true);
    expect(track.style.transform).toBe(initial);
    expect(active()).toBe(original);
    pointer("pointerup", 40, 5, 2000);
    expect(active()).not.toBe(original);
    expect(document.activeElement).toBe(active());
    expect(rail.dataset.moving).toBe("false");
    act(() => void key(active(), "ArrowLeft"));
    expect(active()).toBe(original);
    expect(document.activeElement).toBe(original);
    await click("#nextBtn");
    expect(active()).not.toBe(original);
    expect(animate).not.toHaveBeenCalled();
  });

  it("snaps and wraps without animation and keeps the selection when filtering", async () => {
    const publication = publicPublication(CURRENT_PUBLICATION, "off");
    await act(async () =>
      root.render(createElement(ReferenceProjectsCarousel, { term, publication })),
    );
    const active = () => el('#projectRail [data-active="true"]').querySelector("h3")!.textContent;
    const original = active();
    await click("#prevBtn");
    expect(active()).not.toBe(original);
    expect(el("#projectRail").dataset.moving).toBe("false");
    await click("#nextBtn");
    expect(active()).toBe(original);
    await click("#nextBtn");
    const chosen = active();
    await click('[data-filter="ongoing"]');
    expect(active()).toBe(chosen);
    await click('[data-filter="all"]');
    expect(active()).toBe(chosen);
    expect(animate).not.toHaveBeenCalled();
  });

  it("moves twice before paint, opens the destination and returns focus to its name", async () => {
    await act(async () => {
      root.render(createElement(OfficerDirectory, { publication: CURRENT_PUBLICATION, term }));
    });
    await vi.dynamicImportSettled();
    const rail = el("#officersRail");
    rail.focus();
    expect(key(rail, "ArrowRight", true)).toBe(true);
    key(rail, "ArrowRight");
    key(rail, "ArrowRight");
    key(rail, "Enter");
    await act(async () => frame?.(16));
    const destination = el('[data-officer-card][data-index="2"] .officer-name-link');
    expect(el("#dialogName").textContent).toBe(destination.querySelector("span")!.textContent);
    expect(el("#profileDialog").hasAttribute("open")).toBe(true);
    await click("#dialogClose");
    expect(document.activeElement).toBe(destination);
    rail.focus();
    key(rail, "ArrowLeft");
    key(rail, "Enter");
    el("#away").focus();
    await act(async () => frame?.(32));
    expect(el("#profileDialog").hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(el("#away"));
  });

  it("restores the keyboard rail after retrying failed officer initialization", async () => {
    const engine = await import("@/components/public/officers/officers.engine");
    const initialize = vi.spyOn(engine, "initOfficersSection").mockImplementationOnce(() => {
      throw Error("Synthetic initialization failure");
    });
    await act(async () =>
      root.render(createElement(OfficerDirectory, { publication: CURRENT_PUBLICATION, term })),
    );
    await vi.dynamicImportSettled();
    expect(initialize).toHaveBeenCalledTimes(1);
    await act(async () => vi.dynamicImportSettled());
    const retry = el("[data-officer-retry]");
    expect(retry.tagName).toBe("BUTTON");
    retry.focus();
    await click("[data-officer-retry]");
    await vi.dynamicImportSettled();
    expect(initialize).toHaveBeenCalledTimes(2);
    const rail = el("#officersRail");
    expect(document.activeElement).toBe(rail);
    key(rail, "Enter");
    await act(async () => frame?.(16));
    expect(el("#profileDialog").hasAttribute("open")).toBe(true);
  });

  it("keeps the caption and never substitutes the project cover when a numbered image fails", async () => {
    uploads.mockResolvedValue([]);
    const page = await ProjectDetailPage({
      params: Promise.resolve({ slug: "project-basa", term: CURRENT_TERM_SLUG }),
    });
    await act(async () => root.render(createElement(SamplePreviewProvider, null, page)));
    const figure = el(".public-project-photo-figure");
    const label = figure.querySelector("figcaption")!.textContent;
    await act(async () => {
      figure.querySelector("img")!.dispatchEvent(new win.Event("error"));
    });
    expect(figure.textContent).toContain("Photograph unavailable");
    expect(figure.textContent).toContain(label);
    expect(figure.querySelector("img")).toBeNull();
  });

  it("keeps a failed thumbnail inside one named button that opens the correct photograph", async () => {
    const images = ["first", "second"].map((alt) => ({
      src: "/" + alt + ".jpg",
      alt,
      isCover: false,
    }));
    await act(async () => root.render(createElement(EventGallery, { title: "Test", images })));
    const thumb = el(".event-gallery-grid figure:nth-child(2) button");
    thumb.focus();
    await act(async () => {
      thumb.querySelector("img")!.dispatchEvent(new win.Event("error"));
    });
    expect(document.activeElement).toBe(thumb);
    expect(thumb.getAttribute("aria-label")).toContain("Open photograph 2 of 2");
    expect(thumb.querySelector("button")).toBeNull();
    expect(thumb.textContent).toContain("Preview unavailable");
    await act(async () => thumb.querySelector("span")!.click());
    expect(el(".event-lightbox-content img").getAttribute("alt")).toBe("second");
  });

  it("retries the failed photograph, then moves on without carrying its error", async () => {
    const images = ["first", "second"].map((alt) => ({
      src: "/" + alt + ".jpg",
      alt,
      isCover: false,
    }));
    await act(async () => root.render(createElement(EventGallery, { title: "Test", images })));
    await click(".event-gallery-thumb");
    const fail = async () =>
      act(async () => {
        el(".event-lightbox-content img").dispatchEvent(new win.Event("error"));
      });
    await fail();
    expect(el(".event-lightbox-error").textContent).toContain("Retry photograph");
    await click(".event-lightbox-error button");
    expect(el(".event-lightbox-content img").getAttribute("alt")).toBe("first");
    await fail();
    await click('[aria-label="Next photograph"]');
    expect(el(".event-lightbox-content img").getAttribute("alt")).toBe("second");
  });
});
