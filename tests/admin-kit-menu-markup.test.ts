import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/components/admin/ui/popover", () => ({
  Popover: ({ trigger, children }: { trigger: ReactNode; children: ReactNode }) =>
    h("div", null, trigger, children),
  usePopoverClose: () => () => {},
}));

import { SortMenu } from "../src/components/admin/ui/sort-menu";
import { FilterMenu } from "../src/components/admin/ui/filter-menu";
import { HistoryButton } from "../src/components/admin/ui/history";

function assertNoSelfExplanatoryHelp(html: string) {
  const ancestors: string[] = [];
  let helpCount = 0;
  for (const match of html.matchAll(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi)) {
    const [tag, name] = match;
    if (tag.startsWith("</")) {
      ancestors.splice(ancestors.lastIndexOf(name));
    } else {
      if (/class="adm-help-tip"/.test(tag)) {
        helpCount += 1;
        expect(ancestors, tag).not.toContain("p");
      }
      if (!/^(input|br|hr|img|meta|link|area|source|wbr)$/.test(name)) ancestors.push(name);
    }
  }
  expect(helpCount).toBe(0);
}

describe("menu HelpTip hydration contract", () => {
  it("omits sort help and names its trigger even without compact", () => {
    const html = renderToStaticMarkup(
      h(SortMenu, {
        options: [{ value: "new", label: "Newest first" }],
        value: "new",
        onChange: () => {},
        helpId: "ui-kit.dialog",
      }),
    );
    assertNoSelfExplanatoryHelp(html);
    expect(html).toContain('aria-label="Sort: Newest first"');
  });
  it("omits help from filter titles and groups", () => {
    const html = renderToStaticMarkup(
      h(FilterMenu, {
        groups: [
          {
            id: "type",
            label: "Type",
            type: "radio",
            options: [{ value: "a", label: "A" }],
            value: "a",
            onChange: () => {},
            helpId: "ui-kit.dialog",
          },
        ],
        onClear: () => {},
        helpId: "ui-kit.dialog",
      }),
    );
    assertNoSelfExplanatoryHelp(html);
  });
  it("omits self-explanatory History help", () => {
    const html = renderToStaticMarkup(
      h(HistoryButton, {
        entityKind: "record",
        entityId: "kit",
        load: async () => [],
        onOpenHistory: () => {},
        helpId: "ui-kit.dialog",
      }),
    );
    expect(html).toMatch(/<button[^>]*aria-label="History"[^>]*>[\s\S]*?<\/button>$/);
    assertNoSelfExplanatoryHelp(html);
  });
});
