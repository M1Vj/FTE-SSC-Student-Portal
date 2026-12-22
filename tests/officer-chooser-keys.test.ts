import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/components/public/officers/officers.engine", () => ({
  initOfficersSection: () => undefined,
}));

import { OfficerDirectory } from "../src/components/public/officer-directory";
import { CURRENT_PUBLICATION, PUBLIC_TERMS } from "../src/domain/public-board-fixture";

const source = readFileSync("src/components/public/officer-directory.tsx", "utf8");
const term = { ...PUBLIC_TERMS[0], isCurrent: true };

// Same person holding two appointments: person.id repeats, so keys must
// carry the render index and the pre-sort source index instead.
const [first, ...rest] = CURRENT_PUBLICATION.appointments;
const doubledPublication = {
  ...CURRENT_PUBLICATION,
  appointments: [first, ...rest, { ...first }],
};

describe("officer directory keys", () => {
  it("keys cards by index and source index", () => {
    expect(source).toContain("${term.slug}-${index}-${entry.sourceIndex}");
    expect(source).not.toContain("${term.slug}-${entry.person.id}");
  });

  it("renders a doubled appointment as two cards with no arrows and no number chooser", () => {
    const markup = renderToStaticMarkup(
      createElement(OfficerDirectory, {
        publication: doubledPublication,
        term,
      }),
    );
    const cards = markup.match(/data-officer-card/g) ?? [];
    expect(cards).toHaveLength(doubledPublication.appointments.length);
    expect(markup).not.toContain("Choose officer");
    expect(markup).not.toContain("Scroll to browse officers");
    expect(markup).not.toContain("Details for");
    // Everyone is on the page, so there is nothing to page through.
    expect(markup).not.toContain('aria-label="Previous officer"');
    expect(markup).not.toContain('aria-label="Next officer"');
    expect(markup.match(/class="officer-name-link"/g)).toHaveLength(cards.length);
  });
});
