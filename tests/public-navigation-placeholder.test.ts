import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TermSelector, TermSelectorPlaceholder } from "@/components/public/term-selector";
import { ThemeTogglePlaceholder } from "@/components/public/theme-toggle";
import { PUBLIC_TERMS } from "@/domain/public-board-fixture";

describe("streamed navigation placeholders", () => {
  for (const value of [PUBLIC_TERMS[0].slug, PUBLIC_TERMS[1].slug, "unknown"]) {
    it(`reserves the real selected term label for ${value} without IDs or controls`, () => {
      const terms = PUBLIC_TERMS.map((term, index) => ({ ...term, isCurrent: index === 0 }));
      const props = { terms, currentTerm: terms[0], value };
      const placeholder = renderToStaticMarkup(createElement(TermSelectorPlaceholder, props));
      const control = renderToStaticMarkup(
        createElement(TermSelector, { ...props, onChange: () => undefined }),
      );
      const label = (markup: string) =>
        markup.match(/class="term-selector-value">(.*?)<\/span><svg/s)?.[1];
      expect(label(placeholder)).toBeDefined();
      expect(label(placeholder)).toBe(label(control));
      expect(placeholder).toContain('aria-hidden="true" inert=""');
      expect(placeholder).toContain('class="term-selector-placeholder"');
      expect(placeholder).not.toMatch(
        /\bid=|<button|tabindex=|aria-controls=|term-selector-trigger/,
      );
    });
  }

  it("keeps the empty-term placeholder noninteractive", () => {
    const markup = renderToStaticMarkup(
      createElement(TermSelectorPlaceholder, { terms: [], value: "" }),
    );
    expect(markup).toContain("No semester selected");
    expect(markup).not.toContain("<button");
  });

  it("renders both CSS-selected theme icons without a theme control or IDs", () => {
    const markup = renderToStaticMarkup(createElement(ThemeTogglePlaceholder));
    expect(markup).toContain('aria-hidden="true" inert=""');
    expect(markup).toContain('class="public-theme-placeholder"');
    expect(markup).toContain('class="public-theme-icon-sun"');
    expect(markup).toContain('class="public-theme-icon-moon"');
    expect(markup).not.toMatch(/\bid=|<button|tabindex=|class="public-theme-toggle"/);
  });
});
