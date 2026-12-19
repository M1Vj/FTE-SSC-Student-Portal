import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
import { AbstractHero } from "../src/components/public/abstract-hero";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";

const term = { ...PUBLIC_TERMS[0], isCurrent: true };
const heroHandoffStyles = readFileSync(
  resolve(process.cwd(), "styles/reference-hero-handoff.css"),
  "utf8",
);

describe("public event hero fidelity", () => {
  it("renders the declaration and event surface within a single hero wrapper", () => {
    const markup = renderToStaticMarkup(
      createElement(AbstractHero, {
        publication: CURRENT_PUBLICATION,
        term,
        historical: false,
      }),
    );
    const heroClasses = Array.from(markup.matchAll(/class="([^"]+)"/g))
      .flatMap(([, classNames]) => classNames.split(" "))
      .filter((className) => className === "hero");

    expect(heroClasses).toHaveLength(1);
    expect(markup.match(/class="hero-inner"/g)).toHaveLength(1);
    expect(markup).toMatch(/class="council-opening hero(?:\s+home-hero)?"/);
  });

  it("keeps featured events connected to their term-aware routes", () => {
    const events = CURRENT_PUBLICATION.events;
    if (!events?.length) throw new Error("The current publication fixture needs a featured event.");
    const event = events[0];
    const markup = renderToStaticMarkup(
      createElement(AbstractHero, {
        publication: CURRENT_PUBLICATION,
        term,
        historical: false,
      }),
    );
    const termQuery = encodeURIComponent(term.slug);

    expect(markup).toContain(`href="/events/${event.slug}?term=${termQuery}"`);
    expect(markup).toContain(`href="/events?term=${termQuery}"`);
    expect(markup).not.toContain("<dialog");
    expect(markup).not.toMatch(/>\s*(?:mock|sample|demo)\s*</i);
  });

  it("uses the requested rotation, directional transition, and mobile stage timing", () => {
    expect(heroHandoffStyles).toContain("animation-duration: 170ms;");
    expect(heroHandoffStyles).toContain("animation-duration: 480ms;");
    expect(heroHandoffStyles).toContain("reference-event-copy-out-forward");
    expect(heroHandoffStyles).toContain("reference-event-copy-in-backward");
    expect(heroHandoffStyles).toContain("min-height: calc(100svh - 120px);");
    expect(heroHandoffStyles).toContain(
      "grid-template-columns: minmax(0, 1.04fr) minmax(500px, 0.96fr);",
    );
    expect(heroHandoffStyles).toContain(
      "grid-template-columns: minmax(0, 0.96fr) minmax(430px, 1.04fr);",
    );
    expect(heroHandoffStyles).toContain("@media (max-width: 540px)");
    expect(heroHandoffStyles).toContain("font-size: clamp(47px, 14vw, 64px);");
    expect(heroHandoffStyles).toContain("min-height: 560px;");
    expect(heroHandoffStyles).toContain(
      '.event-hero-images[data-edge="left"] .event-hero-previous span',
    );
    expect(heroHandoffStyles).toContain(
      '.event-hero-images[data-edge="right"] .event-hero-next span',
    );
    expect(heroHandoffStyles).toContain("@media (max-width: 820px)");
    expect(heroHandoffStyles).toContain("height: 610px;");
    expect(heroHandoffStyles).toContain("@media (prefers-reduced-motion: reduce)");
    const component = readFileSync("src/components/public/event-hero.tsx", "utf8");
    expect(component).toContain('closest<HTMLElement>(".council-opening.hero")');
    expect(component).toMatch(/[,(]\s*7200\s*[,)]/);
  });
});
