import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TermSelector } from "@/components/public/term-selector";
import { PUBLIC_BOARD_FIXTURE } from "@/domain/public-board-fixture";
describe("public term selector", () => {
  it("excludes an archived row even when supplied as the selected/current fallback", () => {
    const archived = {
      ...PUBLIC_BOARD_FIXTURE.terms[0]!,
      academicYear: "2998-2999",
      publicationStatus: "archived" as const,
      isCurrent: true,
    };
    const published = {
      ...PUBLIC_BOARD_FIXTURE.terms[1]!,
      publicationStatus: "published" as const,
      isCurrent: false,
    };
    const html = renderToStaticMarkup(
      createElement(TermSelector, {
        terms: [archived, published],
        currentTerm: archived,
        value: archived.slug,
        onChange: () => {},
      }),
    );
    expect(html).not.toContain("2998–99");
    expect(html).not.toContain("Historical record");
    expect(html).toContain("Past term");
    expect(html).toContain("AY 2025–26");
  });
});
