import { createElement as h, type MouseEvent, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activateTableRow } from "../src/components/admin/ui/row-activation";
import { PaginationBar } from "../src/components/admin/ui/pagination-bar";
import { TextField, TextareaField } from "../src/components/admin/ui/fields";
import { HelpTip, conciseHelp } from "../src/components/admin/help/help-tip";
import { tours } from "../src/components/admin/help/tours";
import { Button } from "../src/components/admin/ui/buttons";
import { Dialog } from "../src/components/admin/ui/dialogs";
import { CorrectionBanner } from "../src/components/admin/ui/correction";

afterEach(() => vi.unstubAllGlobals());

it("correction banners omit duplicate Cancel controls when the dialog owns cancellation", () => {
  const dialogBanner = renderToStaticMarkup(h(CorrectionBanner));
  expect(dialogBanner).toContain("Correcting a locked item");
  expect(dialogBanner).not.toContain("<button");
  const pageBanner = renderToStaticMarkup(h(CorrectionBanner, { onCancel: () => {} }));
  expect(pageBanner).toContain("<button");
  expect(pageBanner).toContain("Cancel");
});

describe("whole-row activation", () => {
  class Target {
    interactive = false;
    closest() {
      return this.interactive ? this : null;
    }
  }
  function setup() {
    vi.stubGlobal("Element", Target);
    vi.stubGlobal("window", { getSelection: () => ({ toString: () => "" }) });
    const opener = { click: vi.fn(), focus: vi.fn(), matches: vi.fn(() => false) };
    const target = new Target();
    const event = {
      target,
      currentTarget: { querySelector: () => opener },
      button: 0,
      defaultPrevented: false,
    };
    return { opener, target, event };
  }
  it("opens a non-interactive cell through the existing primary control", () => {
    const { event, opener } = setup();
    activateTableRow(event as unknown as MouseEvent<HTMLTableRowElement>);
    expect(opener.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(opener.click).toHaveBeenCalledOnce();
  });
  it("leaves links, controls and selected text alone", () => {
    const { event, opener, target } = setup();
    target.interactive = true;
    activateTableRow(event as unknown as MouseEvent<HTMLTableRowElement>);
    target.interactive = false;
    vi.stubGlobal("window", { getSelection: () => ({ toString: () => "selected text" }) });
    activateTableRow(event as unknown as MouseEvent<HTMLTableRowElement>);
    expect(opener.click).not.toHaveBeenCalled();
  });
  it("does not consume modified clicks, middle clicks or disabled openers", () => {
    const { event, opener } = setup();
    for (const extra of [
      { ctrlKey: true },
      { metaKey: true },
      { button: 1 },
      { defaultPrevented: true },
    ]) {
      activateTableRow({ ...event, ...extra } as unknown as MouseEvent<HTMLTableRowElement>);
    }
    opener.matches.mockReturnValue(true);
    activateTableRow(event as unknown as MouseEvent<HTMLTableRowElement>);
    expect(opener.click).not.toHaveBeenCalled();
  });
});

it("hides pagination for one page and preserves navigation for multiple pages", () => {
  expect(
    renderToStaticMarkup(h(PaginationBar, { page: 1, pageCount: 1, total: 4, pageSize: 20 })),
  ).toBe("");
  const html = renderToStaticMarkup(
    h(PaginationBar, {
      page: 1,
      pageCount: 2,
      total: 25,
      pageSize: 20,
      hrefFor: (p) => `?page=${p}`,
    }),
  );
  expect(html).toContain('href="?page=2"');
  expect(html).toContain("Page 1 of 2");
  expect(html).not.toContain("Showing");
});

it("shows a counter and its description only at 80 percent of the limit", () => {
  const fields: ComponentType<{
    id: string;
    label: string;
    maxLength: number;
    defaultValue: string;
  }>[] = [TextField, TextareaField];
  for (const Field of fields) {
    const below = renderToStaticMarkup(
      h(Field, { id: "copy", label: "Copy", maxLength: 10, defaultValue: "1234567" }),
    );
    expect(below).not.toContain('id="copy-count"');
    expect(below).not.toContain('aria-describedby="copy-count"');
    const atLimit = renderToStaticMarkup(
      h(Field, { id: "copy", label: "Copy", maxLength: 10, defaultValue: "12345678" }),
    );
    expect(atLimit).toContain('id="copy-count"');
    expect(atLimit).toContain('aria-describedby="copy-count"');
    expect(atLimit).toContain("8/10");
  }
});

it("renders help only for the allowed non-obvious fields", () => {
  expect(renderToStaticMarkup(h(HelpTip, { id: "dashboard.todo" }))).toBe("");
  for (const id of Object.keys(conciseHelp)) {
    const html = renderToStaticMarkup(h(HelpTip, { id }));
    expect(html, id).toContain('class="adm-help-tip"');
    expect(html, id).not.toContain("What it is");
  }
});

it("keeps owned tour steps to fourteen words", () => {
  for (const page of [
    "dashboard",
    "projects",
    "project-editor",
    "finances",
    "records",
    "events",
    "ui-kit",
  ]) {
    for (const step of tours[page]!.steps)
      expect(step.body.split(/\s+/).length, `${page}: ${step.title}`).toBeLessThanOrEqual(14);
  }
});

it("read-only dialogs have one header Close control and no footer", () => {
  const html = renderToStaticMarkup(
    h(Dialog, {
      open: false,
      onOpenChange: () => {},
      title: "Details",
      children: "Item details",
      help: "ui-kit.dialog",
    }),
  );
  expect(html.match(/aria-label="Close"/g)).toHaveLength(1);
  expect(html).toContain('width="20" height="20"');
  expect(html).not.toContain("adm-dialog__foot");
  expect(html).not.toContain("adm-help-tip");
});

it("create and CSV actions have one decorative leading icon and preserve explicit icons", () => {
  for (const action of [
    "Log expense",
    "Schedule meeting",
    "New project",
    "Add record",
    "New event",
    "Add officer",
    "Add term",
    "Download CSV",
  ]) {
    const html = renderToStaticMarkup(h(Button, { variant: "primary" }, action));
    expect(html.match(/<svg/g), action).toHaveLength(1);
    expect(html.indexOf("<svg"), action).toBeLessThan(html.indexOf(`<span>${action}</span>`));
    expect(html, action).toContain('aria-hidden="true"');
  }
  const html = renderToStaticMarkup(
    h(Button, { icon: h("svg", { "data-explicit": true }) }, "Add record"),
  );
  expect(html.match(/<svg/g)).toHaveLength(1);
  expect(html).toContain("data-explicit");
});
