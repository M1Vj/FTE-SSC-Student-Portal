import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  DialogStack,
  type DialogStackView,
  type DialogStackState,
} from "../src/components/admin/ui/dialogs";
import { FilterMenu, type FilterMenuGroup } from "../src/components/admin/ui/filter-menu";

vi.mock("../src/components/admin/ui/popover", () => ({
  Popover: ({ children }: { children: import("react").ReactNode }) => children,
  usePopoverClose: () => () => {},
}));

describe("K13 stack header actions", () => {
  it("places history before Close in the header and preserves headerExtra in the body", () => {
    const current = {
      id: "detail",
      title: "Record",
      history: h("button", null, "Header history"),
      headerExtra: h("p", null, "Legacy body extra"),
      body: h("p", null, "Detail body"),
    } as DialogStackView;
    const stack: DialogStackState = {
      current,
      stack: [current],
      depth: 1,
      push: () => {},
      pop: () => {},
      replace: () => {},
      reset: () => {},
    };
    const html = renderToStaticMarkup(
      h(DialogStack, { open: true, onOpenChange: () => {}, stack }),
    );
    const header = html.match(/<header[^>]*>(.*?)<\/header>/s)?.[1] ?? "";
    expect(header).toContain("Header history");
    expect(header.indexOf("Header history")).toBeLessThan(header.indexOf('aria-label="Close"'));
    expect(header).not.toContain("Legacy body extra");
    expect(html.indexOf("Legacy body extra")).toBeGreaterThan(
      html.indexOf('class="adm-dialog__body"'),
    );
    expect(html.indexOf("Legacy body extra")).toBeLessThan(html.indexOf("Detail body"));
  });
});

describe("K11/K12 calendar rendering", () => {
  function renderCalendar(daysWithItems?: string[]) {
    const group = {
      id: "meeting-date",
      label: "Date",
      type: "date",
      value: "2026-10-05",
      onChange: () => {},
      daysWithItems,
    } as FilterMenuGroup;
    return renderToStaticMarkup(h(FilterMenu, { groups: [group], onClear: () => {} }));
  }
  it("marks only matching days and announces the meeting marker in a full date name", () => {
    const html = renderCalendar(["2026-10-05", "2026-09-30"]);
    expect(html).toContain('aria-label="Monday, 5 October 2026, has meetings"');
    expect(html).toContain('aria-label="Wednesday, 30 September 2026, has meetings"');
    expect(html.match(/class="adm-filter-date__dot"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Tuesday, 6 October 2026"');
    expect(renderCalendar()).not.toContain('class="adm-filter-date__dot"');
  });
  it("exposes exactly one focusable day and full-name weekday abbreviations", () => {
    const html = renderCalendar();
    expect(html).toContain('role="grid"');
    expect(html.match(/role="columnheader"/g)).toHaveLength(7);
    expect(html.match(/role="gridcell"/g)).toHaveLength(35);
    const buttons = html.match(/<button[^>]*class="adm-filter-date__day"[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(28);
    expect(buttons.filter((button) => button.includes('tabindex="0"'))).toHaveLength(1);
    expect(buttons.find((button) => button.includes('tabindex="0"'))).toContain(
      'aria-label="Monday, 5 October 2026"',
    );
    for (const name of [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ])
      expect(html).toContain(`<abbr title="${name}">`);
  });
});
