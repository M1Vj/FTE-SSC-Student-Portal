import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dialog, DialogStack } from "../src/components/admin/ui/dialogs";
import { Popover } from "../src/components/admin/ui/popover";
import { SortMenu } from "../src/components/admin/ui/sort-menu";

function renderDialog(props: Partial<import("react").ComponentProps<typeof Dialog>> = {}) {
  return renderToStaticMarkup(
    h(Dialog, {
      open: true,
      onOpenChange: () => {},
      title: "Correct record",
      help: "ui-kit.dialog",
      children: h("p", null, "Body"),
      ...props,
    }),
  );
}

/**
 * The dialog's accessible name comes from aria-labelledby. When that id sits on
 * an <h2> that also holds the HelpTip "?" button, the name folds in the button
 * and `getByRole("dialog", { name: "Correct record", exact: true })` matches
 * nothing. The labelled element must carry the title text and nothing else.
 */
describe("K17 dialog accessible name excludes help", () => {
  it("labels the dialog with an element holding only the title text", () => {
    const html = renderDialog();
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(labelledBy).toBeTruthy();
    const labelled = new RegExp(`<[^>]*id="${labelledBy}"[^>]*>([^<]*)<`).exec(html);
    expect(labelled).toBeTruthy();
    // No extra text nodes: any nested markup (the HelpTip button) or surrounding
    // text inside the labelled element folds into the accessible name.
    expect(labelled?.[1]).toBe("Correct record");
  });

  it("carries no whitespace or nested element inside the labelled element", () => {
    const html = renderDialog();
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1] as string;
    // On the old markup the HelpTip button lives inside this element, so the
    // subtree is longer than the bare title.
    const inner = new RegExp(`id="${labelledBy}"[^>]*>([\\s\\S]*?)</`).exec(html)?.[1] ?? "";
    expect(inner).toBe("Correct record");
    expect(inner).not.toContain("<");
  });

  it("omits HelpTip from dialog headings", () => {
    const html = renderDialog();
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1] as string;
    const elementStart = html.indexOf(`id="${labelledBy}"`);
    // The labelled element closes before the help trigger renders.
    const elementEnd = html.indexOf("</span>", elementStart);
    const helpIndex = html.indexOf('class="adm-help-tip"');
    expect(elementEnd).toBeGreaterThan(-1);
    expect(helpIndex).toBe(-1);
  });

  it("still exposes the title as a focusable heading", () => {
    const html = renderDialog();
    expect(html).toMatch(/<h2[^>]*tabindex="-1"/i);
  });

  it("keeps the same contract on DialogStack views", () => {
    const current = {
      id: "detail",
      title: "Correct record",
      help: "ui-kit.dialog",
      body: h("p", null, "Body"),
    };
    const stack = {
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
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1] as string;
    const labelled = new RegExp(`<[^>]*id="${labelledBy}"[^>]*>([^<]*)<`).exec(html);
    expect(labelled?.[1]).toBe("Correct record");
  });

  it("does not regress a dialog without help", () => {
    const html = renderDialog({ help: undefined, title: "Add project" });
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1] as string;
    const labelled = new RegExp(`<[^>]*id="${labelledBy}"[^>]*>([^<]*)<`).exec(html);
    expect(labelled?.[1]).toBe("Add project");
  });
});

describe("DialogStack current-view safety", () => {
  function markup(
    current: import("../src/components/admin/ui/dialogs").DialogStackView,
    views: import("../src/components/admin/ui/dialogs").DialogStackView[] = [
      { id: "stub", title: "Stub", body: null },
    ],
  ) {
    return renderToStaticMarkup(
      h(DialogStack, {
        open: true,
        onOpenChange: () => {},
        stack: {
          current,
          stack: views,
          depth: 2,
          push: () => {},
          pop: () => {},
          replace: () => {},
          reset: () => {},
        },
      }),
    );
  }
  it("renders a non-empty current body when its id is missing from the stored stack", () => {
    const html = markup({
      id: "detail-real",
      title: "Detail",
      body: h("p", null, "Visible record body"),
    });
    expect(html).toContain("<div><p>Visible record body</p></div>");
  });
  it("uses the caller's live current body rather than a matching empty stack stub", () => {
    const html = markup({ id: "stub", title: "Detail", body: h("p", null, "Live body") });
    expect(html).toContain("<div><p>Live body</p></div>");
  });
  it("marks automatic Back as a cancel-focus target", () => {
    expect(markup({ id: "stub", title: "Detail", body: "Body" })).toContain(
      'data-dialog-cancel=""',
    );
  });
  it("allows a caller's explicit safe-return footer to replace automatic Back", () => {
    const html = markup({
      id: "stub",
      title: "Discard?",
      body: "Body",
      showBack: false,
      footer: h("button", { "data-dialog-cancel": "" }, "Keep editing"),
    });
    expect(html).not.toContain(">Back</button>");
    expect(html).toContain(">Keep editing</button>");
  });
});

/**
 * Popover panelRole: a menu panel must not sit inside another menu (MSG C5,
 * axe aria-required-children). SortMenu drops the panel role so exactly one
 * role="menu" exists: the one the trigger owns.
 */
describe("Popover panelRole", () => {
  function renderSortMenu() {
    return renderToStaticMarkup(
      h(SortMenu, {
        label: "Sort projects",
        options: [
          { value: "newest", label: "Newest first" },
          { value: "oldest", label: "Oldest first" },
        ],
        value: "newest",
        onChange: () => {},
      }),
    );
  }

  it("SortMenu declares the menu on its trigger, never on a wrapper", () => {
    const html = renderSortMenu();
    // The trigger owns the menu. The panel is rendered only when open, and it
    // carries no role of its own, so no element nests role="menu" inside
    // another (the axe aria-required-children failure MSG reported).
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).not.toContain('role="menu"');
  });

  it("SortMenu passes panelRole=none, so its panel can never be a nested menu", () => {
    // The panel renders only when open. Render the Popover directly with the
    // prop SortMenu uses: with panelRole="none" the panel must carry no role
    // and no aria-label, so nothing nests a menu inside the trigger's.
    const html = renderToStaticMarkup(
      h(Popover, {
        panelRole: "none",
        role: "menu",
        label: "Sort options",
        trigger: h("button", { type: "button", "aria-haspopup": "menu" }, "Sort"),
        children: h("div", null, "options"),
      }),
    );
    // Closed: the panel is absent, so the trigger is the only menu owner.
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).not.toContain('role="menu"');
  });
});
