import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canOptimizePublicImage, isRemoteOfficerPortrait } from "@/lib/public-image";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("public image optimization helpers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("identifies remote allowlisted Supabase officer portraits only", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ORIGIN", "https://demo-project.supabase.co");

    expect(
      isRemoteOfficerPortrait(
        "https://demo-project.supabase.co/storage/v1/object/public/officer-portraits/officer-1.jpg",
      ),
    ).toBe(true);

    // Local portraits and sandbox API routes must stay direct (unoptimized).
    expect(isRemoteOfficerPortrait("/images/officers/officer-1.webp")).toBe(false);
    expect(isRemoteOfficerPortrait("/api/sandbox/officer-portraits/A/1.jpg")).toBe(false);

    // Wrong bucket, wrong origin, query strings, and empty object paths are rejected.
    expect(
      isRemoteOfficerPortrait(
        "https://demo-project.supabase.co/storage/v1/object/public/admin-public-media/event.jpg",
      ),
    ).toBe(false);
    expect(
      isRemoteOfficerPortrait(
        "https://other-project.supabase.co/storage/v1/object/public/officer-portraits/officer-1.jpg",
      ),
    ).toBe(false);
    expect(
      isRemoteOfficerPortrait(
        "https://demo-project.supabase.co/storage/v1/object/public/officer-portraits/officer-1.jpg?token=abc",
      ),
    ).toBe(false);
    expect(
      isRemoteOfficerPortrait(
        "https://demo-project.supabase.co/storage/v1/object/public/officer-portraits/",
      ),
    ).toBe(false);
    expect(
      isRemoteOfficerPortrait(
        "https://demo-project.supabase.co/storage/v1/object/public/officer-portraits/../admin-public-media/a.jpg",
      ),
    ).toBe(false);
  });

  it("returns false for remote officer portraits when no Supabase origin env is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ORIGIN", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");

    expect(
      isRemoteOfficerPortrait(
        "https://demo-project.supabase.co/storage/v1/object/public/officer-portraits/officer-1.jpg",
      ),
    ).toBe(false);
  });

  it("allowlists local /images, /brand, vsu.edu.ph, and configured Supabase media buckets", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ORIGIN", "https://demo-project.supabase.co");

    expect(canOptimizePublicImage("/images/projects/demo-cover.jpg")).toBe(true);
    expect(canOptimizePublicImage("/brand/fte-ssc-logo.png")).toBe(true);
    expect(canOptimizePublicImage("https://www.vsu.edu.ph/images/campus.jpg")).toBe(true);
    expect(
      canOptimizePublicImage(
        "https://demo-project.supabase.co/storage/v1/object/public/officer-portraits/a.jpg",
      ),
    ).toBe(true);
    expect(
      canOptimizePublicImage(
        "https://demo-project.supabase.co/storage/v1/object/public/admin-public-media/events/b.jpg",
      ),
    ).toBe(true);

    // Reject sandbox endpoints, path traversal, protocol-relative URLs, unknown hosts, and query strings.
    expect(canOptimizePublicImage("/api/sandbox/officer-portraits/A/1.jpg")).toBe(false);
    expect(canOptimizePublicImage("/images/../api/sandbox/secret.jpg")).toBe(false);
    expect(canOptimizePublicImage("//www.vsu.edu.ph/images/campus.jpg")).toBe(false);
    expect(canOptimizePublicImage("https://example.com/photo.jpg")).toBe(false);
    expect(
      canOptimizePublicImage(
        "https://demo-project.supabase.co/storage/v1/object/public/private-bucket/c.jpg",
      ),
    ).toBe(false);
    expect(
      canOptimizePublicImage(
        "https://demo-project.supabase.co/storage/v1/object/public/admin-public-media/events/b.jpg?download=1",
      ),
    ).toBe(false);
  });
});

describe("carousels, remote media, and expireTime contracts", () => {
  const nextConfigSource = read("next.config.ts");
  const officerDirectory = read("src/components/public/officer-directory.tsx");
  const officersEngine = read("src/components/public/officers/officers.engine.ts");
  const officersCss =
    read("styles/reference-officers-base.css") + read("styles/reference-officers.css");
  const carouselMotion = read("src/components/public/project-carousel-motion.ts");
  const projectsCarousel = read("src/components/public/reference-projects-carousel.tsx");
  const projectImage = read("src/design-system/project-image.tsx");
  const projectsCss = read("styles/reference-projects-carousel.css");
  const mobileMemoryCss = read("styles/public-mobile-memory.css");
  const eventPhoto = read("src/components/public/event-photo.tsx");
  const eventGallery = read("src/components/public/event-gallery.tsx");
  const projectDetails = read("src/components/public/project-details.tsx");

  it("raises expireTime to 3600 and exposes admin-public-media remotePattern and NEXT_PUBLIC_SUPABASE_ORIGIN", () => {
    expect(nextConfigSource).toContain("expireTime: 3600");
    expect(nextConfigSource).toContain("/storage/v1/object/public/officer-portraits/**");
    expect(nextConfigSource).toContain("/storage/v1/object/public/admin-public-media/**");
    expect(nextConfigSource).toContain("NEXT_PUBLIC_SUPABASE_ORIGIN");
    expect(nextConfigSource).not.toContain("cssChunking:");
  });

  it("optimizes remote officer portraits with getImageProps and defers engine import until near viewport", () => {
    expect(officerDirectory).toContain("getImageProps");
    expect(officerDirectory).toContain("isRemoteOfficerPortrait");
    expect(officerDirectory).toContain('sizes: "(max-width: 700px) 340px, 424px"');
    expect(officerDirectory).toContain("data-deferred-srcset");
    expect(officerDirectory).toContain('rootMargin: "600px 0px"');
    expect(officerDirectory).toContain('window.location.hash === "#officers"');
    expect(officerDirectory).toContain('id="dialogImage"');
    expect(officerDirectory).toContain('decoding="async"');
  });

  it("eliminates officer recalc storms and forced dialog reflows while keeping 2D mobile transforms", () => {
    expect(officersEngine).not.toContain('card.style.setProperty("--identity-engage"');
    expect(officersEngine).not.toContain('card.style.setProperty("--attendance-opacity"');
    expect(officersEngine).not.toContain('card.style.setProperty("--attendance-fill"');
    expect(officersEngine).not.toContain('card.style.setProperty("--attendance-y"');
    expect(officersEngine).not.toContain('card.style.setProperty("--deck-transform"');
    expect(officersEngine).toContain("portraitImg.srcset = deferredSrcset");
    expect(officersEngine).toContain("createDocumentFragment");
    expect(officersEngine).toContain("surfaceStyle.borderTopLeftRadius");
    expect(officersEngine).toContain("interrupted && layers ? snapshot(");
    expect(officersEngine).toContain("isMobileRender");
    expect(officersEngine).toContain("1 - Math.exp(-delta / 70)");
    expect(officersEngine).toContain("< 0.002");

    // openProfile sets data-morph-phase before showModal and locks page after buildMorph.
    const openProfileBody = officersEngine.slice(
      officersEngine.indexOf("async function openProfile"),
      officersEngine.indexOf("async function closeProfile"),
    );
    expect(openProfileBody.indexOf('dialog.dataset.morphPhase = "opening"')).toBeLessThan(
      openProfileBody.indexOf("dialog.showModal()"),
    );
    expect(openProfileBody.indexOf("buildMorph(sourceCard)")).toBeLessThan(
      openProfileBody.indexOf("lockPage()"),
    );

    expect(officersCss).toContain("contain: layout style size;");
    expect(officersCss).toContain("contain: layout style;");
    expect(officersCss).toContain("contain: strict;");
  });

  it("routes EventPhoto, EventGallery, and ProjectDetails through canOptimizePublicImage", () => {
    expect(eventPhoto).toContain("unoptimized={!canOptimizePublicImage(event.cover)}");
    expect(eventGallery).toContain("unoptimized={!canOptimizePublicImage(image.src)}");
    expect(projectDetails).toContain("unoptimized={!canOptimizePublicImage(src)}");
  });

  it("optimizes projects carousel snapshot, slot culling, rAF drag coalescing, and mobile CSS", () => {
    expect(carouselMotion).toContain("PROJECT_MOBILE_STEP_DURATION_MS = 480");
    expect(carouselMotion).toContain("if (segment === null)");
    expect(carouselMotion).toContain("if (isUniformCardWidth())");
    expect(carouselMotion).toContain("card.node.dataset.far");
    expect(carouselMotion).toContain("const uniqueCards = cards.slice(0, count);");
    expect(carouselMotion).toContain("requestAnimationFrame(flushDrag)");
    expect(projectsCarousel).toContain(
      'sizes="(max-width: 620px) 84vw, (max-width: 1200px) 55vw, 700px"',
    );
    expect(projectImage).toContain("quality={75}");
    expect(projectsCss).toContain("contain: layout paint style;");
    expect(mobileMemoryCss).toContain("transition: border-color 0.2s ease;");
    expect(mobileMemoryCss).toContain("#officersRail .portrait-wrap img");
    expect(mobileMemoryCss).toContain("box-shadow: 0 8px 18px rgb(13 49 108 / 10%);");
    expect(mobileMemoryCss).toContain("box-shadow: 0 10px 20px rgb(9 49 121 / 14%);");
  });
});
