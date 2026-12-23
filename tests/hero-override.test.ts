import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
import { AbstractHero, splitHeroHeadline } from "@/components/public/abstract-hero";
import {
  customHeroHeadline,
  hasCustomAnnouncement,
  homeSectionOrder,
  visibleNavigableSections,
} from "@/domain/home-sections";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import { visiblePublicLinks } from "@/components/public/public-shell";
import { fixturePublicBoardRepository } from "@/domain/public-board-fixture";

const page = readFileSync("app/(site)/(public)/page.tsx", "utf8");

async function renderHero(headline?: string) {
  const board = await fixturePublicBoardRepository.getPublicBoard();
  if (board.state !== "ready") throw new Error("fixture board must be ready");
  return renderToStaticMarkup(
    createElement(AbstractHero, {
      historical: false,
      publication: board.publication,
      term: board.term,
      headline,
    }),
  );
}

describe("configurable hero headline", () => {
  it("renders the designed headline when settings keep the default", async () => {
    expect(customHeroHeadline(DEFAULT_SITE_SETTINGS)).toBe("Open governance. Informed students.");
    expect(splitHeroHeadline(DEFAULT_SITE_SETTINGS.heroHeadline)).toEqual([
      "Open governance.",
      "Informed students.",
    ]);
    const markup = await renderHero(customHeroHeadline(DEFAULT_SITE_SETTINGS));
    expect(markup.match(/<h1/g)).toHaveLength(1);
    expect(markup).toMatch(/<h1[^>]*>.*Open.*governance\..*Informed.*students\..*<\/h1>/s);
  });

  it("renders a customized headline inside the single hero h1", async () => {
    const settings = { ...DEFAULT_SITE_SETTINGS, heroHeadline: "Students First. Records Open." };
    const markup = await renderHero(customHeroHeadline(settings));
    expect(markup.match(/<h1/g)).toHaveLength(1);
    expect(markup).toMatch(/<h1[^>]*>.*Students.*First\..*Records.*Open\..*<\/h1>/s);
    expect(markup).not.toContain("Open governance.");
  });

  it("splits headlines into two display lines", () => {
    expect(splitHeroHeadline("Students First. Records Open.")).toEqual([
      "Students First.",
      "Records Open.",
    ]);
    expect(splitHeroHeadline("Open books for every student")).toEqual([
      "Open books for",
      "every student",
    ]);
    expect(splitHeroHeadline("Transparency")).toEqual(["Transparency", ""]);
  });

  it("no longer renders a sibling override outside the hero", () => {
    expect(page).not.toContain("hero-override");
    expect(page).toContain("headline={settings.heroHeadline}");
  });
});

describe("events toggle", () => {
  it("replaces the event showcase with the brand emblem when events are off", async () => {
    const board = await fixturePublicBoardRepository.getPublicBoard();
    if (board.state !== "ready") throw new Error("fixture board must be ready");
    const render = (showEvents: boolean) =>
      renderToStaticMarkup(
        createElement(AbstractHero, {
          historical: false,
          publication: board.publication,
          term: board.term,
          showEvents,
        }),
      );
    const on = render(true);
    const off = render(false);
    expect(on).toContain('data-events="on"');
    expect(on).toContain("All events");
    expect(off).toContain('data-events="off"');
    expect(off).toContain("home-hero-emblem");
    expect(off).not.toContain("All events");
    expect(off.match(/<h1/g)).toHaveLength(1);
  });

  it("defaults showEvents to true and parses the snake_case column", async () => {
    const { parseSiteSettings, validateSiteSettings } = await import("@/domain/site-settings");
    expect(DEFAULT_SITE_SETTINGS.showEvents).toBe(true);
    expect(parseSiteSettings({ show_events: false }).showEvents).toBe(false);
    expect(parseSiteSettings({ show_events: "no" }).showEvents).toBe(true);
    expect(validateSiteSettings({ ...DEFAULT_SITE_SETTINGS, showEvents: "x" }).ok).toBe(false);
  });
});

describe("announcements and section order", () => {
  it("shows an announcement only when enabled and customized", () => {
    expect(hasCustomAnnouncement(DEFAULT_SITE_SETTINGS)).toBe(false);
    expect(
      hasCustomAnnouncement({ ...DEFAULT_SITE_SETTINGS, announcementTitle: "Assembly moved" }),
    ).toBe(true);
    expect(
      hasCustomAnnouncement({
        ...DEFAULT_SITE_SETTINGS,
        announcementTitle: "Assembly moved",
        showAnnouncements: false,
      }),
    ).toBe(false);
  });

  it("keeps the configured order and always includes the hero", () => {
    expect(homeSectionOrder(["announcements", "hero", "funds"])).toEqual([
      "announcements",
      "hero",
      "funds",
    ]);
    expect(homeSectionOrder(["projects", "funds"])).toEqual(["hero", "projects", "funds"]);
  });
});

describe("navigation follows visible sections", () => {
  it("drops links for omitted sections", () => {
    const visible = visibleNavigableSections(["hero", "projects", "officers"]);
    expect(visible).toEqual(["projects", "officers"]);
    expect(visiblePublicLinks(visible).map((link) => link.id)).toEqual(["projects", "officers"]);
  });

  it("keeps every link when no section list is supplied", () => {
    expect(visiblePublicLinks().map((link) => link.id)).toEqual([
      "projects",
      "funds",
      "documents",
      "officers",
    ]);
  });
});
