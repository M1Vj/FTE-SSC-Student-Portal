import { readFileSync } from "node:fs";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KeyFigures } from "../src/components/admin/ui/key-figures";
import { PendingButton } from "../src/components/admin/ui/states";
import { LoadError } from "../src/components/admin/ui/states";
import { ScrollTable, type ScrollTableProps } from "../src/components/admin/ui/scroll-table";
import { PageToolbar } from "../src/components/admin/ui/page-toolbar";
import { FilterMenu } from "../src/components/admin/ui/filter-menu";
import { SortMenu } from "../src/components/admin/ui/sort-menu";
import { StatStrip } from "../src/components/admin/ui/core";
import { formatMoneyCents, formatMoneyDisplay } from "../src/components/admin/ui/fields";
import { content as shellHelp } from "../src/components/admin/help/content/shell";

const kitCss = readFileSync("styles/admin-kit.css", "utf8");
const foundationCss = readFileSync("styles/admin-foundation.css", "utf8");
const overridesCss = readFileSync("styles/admin-contrast-overrides.css", "utf8");
const shellSrc = readFileSync("src/components/admin/admin-shell.tsx", "utf8");
const reasonSrc = readFileSync("src/components/admin/ui/reason-dialog.tsx", "utf8");
const statesSrc = readFileSync("src/components/admin/ui/states.tsx", "utf8");
const fieldsSrc = readFileSync("src/components/admin/ui/fields.tsx", "utf8");
const figuresSrc = readFileSync("src/components/admin/ui/key-figures.tsx", "utf8");

type Row = { id: string; title: string };
const COLUMNS = [{ key: "t", header: "Title", render: (row: Row) => row.title }];
const rowKey = (row: Row) => row.id;
const rowLabel = (row: Row) => row.title;
// Generic component: pin Row so createElement infers the props exactly.
const TableForTest = ScrollTable as unknown as (props: ScrollTableProps<Row>) => ReactElement;
const MOBILE = {
  primary: (row: Row) => row.title,
  meta: () => "meta",
  trailing: () => "Trailing status",
};
const EMPTY = h("p", null, "Nothing here");

describe("fix round 1: KeyFigures (visual #1, K3, F7)", () => {
  it("stacks a 12/16 label with inline help above a 20/28 value", () => {
    const html = renderToStaticMarkup(
      h(KeyFigures, {
        items: [{ label: "Balance", value: "₱1.00", help: "finances.balance" }],
      }),
    );
    expect(html).toContain("adm-key-figures__label");
    expect(html).toContain("adm-help-tip");
    const labelAt = html.indexOf("adm-key-figures__label");
    const helpAt = html.indexOf("adm-help-tip");
    const valueAt = html.indexOf("<strong");
    expect(labelAt).toBeGreaterThanOrEqual(0);
    // The help icon sits inside the label line, before the value below it.
    expect(helpAt).toBeGreaterThan(labelAt);
    expect(valueAt).toBeGreaterThan(helpAt);
    expect(kitCss).toContain(".adm-key-figures__label");
    expect(kitCss).toContain("font-size: 12px");
    expect(kitCss).toContain("font-size: 20px");
  });

  it("renders no dot separators: figures are spaced by a 24px column gap", () => {
    const html = renderToStaticMarkup(
      h(KeyFigures, {
        items: [
          { label: "Total", value: "1" },
          { label: "Spent", value: "2" },
        ],
      }),
    );
    expect(html).not.toContain("adm-key-figures__sep");
    expect(kitCss).not.toContain(".adm-key-figures__sep");
    expect(kitCss).toMatch(/\.adm-key-figures\s*\{[^}]*column-gap:\s*24px/);
  });

  it("keys repeated labels uniquely", () => {
    expect(figuresSrc).toContain("`${item.label}::${index}`");
    const html = renderToStaticMarkup(
      h(KeyFigures, {
        items: [
          { label: "Total", value: "1" },
          { label: "Total", value: "2" },
        ],
      }),
    );
    expect(html.match(/>Total</g)?.length).toBe(2);
    expect(html.match(/>1</g)?.length).toBe(1);
    expect(html.match(/>2</g)?.length).toBe(1);
  });

  it("keys StatStrip repeats uniquely", () => {
    const html = renderToStaticMarkup(
      h(StatStrip, {
        items: [
          { label: "Total", value: "1" },
          { label: "Total", value: "2" },
        ],
      }),
    );
    expect(html.match(/>Total</g)?.length).toBe(2);
  });
});

describe("fix round 1: ScrollTable mobile rows (visual #2, #3, adversary F3)", () => {
  const base = {
    caption: "Records",
    columns: COLUMNS,
    rows: [{ id: "a", title: "Alpha" }],
    rowKey,
    rowLabel,
    mobile: MOBILE,
    emptyState: EMPTY,
  };

  it("keeps the trailing slot in the accessibility tree", () => {
    const html = renderToStaticMarkup(h(TableForTest, base));
    expect(html).toContain("adm-scroll-list__trailing");
    expect(html).toContain("Trailing status");
    expect(html).not.toContain('adm-scroll-list__trailing" aria-hidden');
  });

  it("renders a static row (no dead button) when nothing opens it", () => {
    const html = renderToStaticMarkup(h(TableForTest, base));
    expect(html).not.toContain("<button");
    expect(html).toContain("adm-scroll-list__button--static");
    expect(html).not.toContain("<a ");
  });

  it("renders an anchor when only a row href exists", () => {
    const html = renderToStaticMarkup(
      h(TableForTest, { ...base, rowHref: (row: Row) => `/admin/records/${row.id}` }),
    );
    expect(html).toContain("<a ");
    expect(html).toContain('href="/admin/records/a"');
  });

  it("renders a button when an opener exists", () => {
    const html = renderToStaticMarkup(h(TableForTest, { ...base, onRowOpen: () => {} }));
    expect(html).toContain("<button");
  });

  it("omits Retry when no retry handler exists, keeps it otherwise", () => {
    const without = renderToStaticMarkup(h(TableForTest, { ...base, loadError: "records" }));
    expect(without).toContain("Could not load records");
    expect(without).not.toContain("Retry");
    const retry = renderToStaticMarkup(
      h(TableForTest, { ...base, loadError: "records", onRetry: () => {} }),
    );
    expect(retry).toContain("Retry");
    const bare = renderToStaticMarkup(h(LoadError, { what: "records" }));
    expect(bare).not.toContain("<button");
  });
});

describe("fix round 1: one pending pattern (visual #9, adversary F1, F2)", () => {
  it("keeps PendingButton disabled and styled when callers pass overrides", () => {
    const html = renderToStaticMarkup(
      h(PendingButton, {
        pending: true,
        pendingLabel: "Saving",
        disabled: false,
        className: "x",
        children: "Save",
      }),
    );
    expect(html).toContain("disabled");
    expect(html).toContain("adm-btn--primary");
    expect(html).toContain("adm-btn__spinner");
    expect(html).toContain("aria-busy");
    expect(html).toContain(">Save<");
  });

  it("honours an explicit submit type and danger tone", () => {
    const html = renderToStaticMarkup(
      h(PendingButton, {
        pending: false,
        pendingLabel: "Saving",
        type: "submit",
        tone: "danger",
        children: "Delete",
      }),
    );
    expect(html).toContain('type="submit"');
    expect(html).toContain("adm-btn--danger");
  });

  it("guards ReasonDialog against double submit with one stable-label pattern", () => {
    expect(reasonSrc).toContain("submittingRef");
    expect(reasonSrc).toContain("if (pending || submittingRef.current) return;");
    expect(reasonSrc).toContain("PendingButton");
    expect(reasonSrc).not.toContain("Saving…");
  });

  it("scopes the dim rule so busy buttons never dim", () => {
    expect(kitCss).toContain(".admin-kit-button:disabled:not([aria-busy=");
    expect(kitCss).toContain(".admin-kit-button[aria-busy=");
    expect(kitCss).toContain("cursor: progress");
  });
});

describe("fix round 1: shell accessibility (visual #5, #6, #7, #13, #17, K2)", () => {
  it("names the account button with the user and test mode", () => {
    expect(shellSrc).toContain("Account menu for ${who}");
    expect(shellSrc).toContain("admin-kit-sr-only");
    expect(shellSrc).toContain(", Test mode");
  });

  it("keeps menu status and email inside menu groups", () => {
    expect(shellSrc).toContain('role="group" aria-label="Test mode"');
    expect(shellSrc).toContain('role="group" aria-label="Signed in"');
    expect(shellSrc).not.toContain('role="presentation"');
  });

  it("keeps the term year in the accessibility tree and labels the control", () => {
    expect(shellSrc).not.toContain('admin-term-year" aria-hidden');
    expect(shellSrc).toContain("aria-label={`Term ${termLabel}");
    expect(kitCss).toContain("clip-path: inset(50%)");
  });

  it("normalises term whitespace to a single-spaced label", () => {
    expect(shellSrc).toContain('value.replace(/\\s+/g, " ")');
  });

  it("anchors the current nav item for tours at every width", () => {
    // Sidebar active item (NavLink) and the phone tab bar item each expose
    // the same tour anchor; spellings differ (JSX attr vs spread key).
    expect(shellSrc).toContain('data-tour="nav-current"');
    expect(shellSrc).toContain('"data-tour": "nav-current"');
  });
});

describe("fix round 1: motion contract (visual #4, #10, #11)", () => {
  it("animates real pages opacity-only at 160ms with no legacy keyframes", () => {
    expect(foundationCss).toContain(".admin-shell .admin-content > div");
    expect(foundationCss).toContain("adm-page-in 160ms");
    expect(foundationCss).not.toContain("admin-page-enter");
    expect(foundationCss).not.toContain("translateY(8px)");
  });

  it("reverses dialog exits with scale and popovers with a rise", () => {
    expect(kitCss).toContain("transform: scale(0.98)");
    expect(kitCss).toContain("@keyframes adm-pop-out");
    expect(kitCss).toContain("translateY(4px)");
  });

  it("focuses every shell control through the single ART token", () => {
    expect(foundationCss).toContain("outline: 2px solid var(--adm-focus)");
    expect(foundationCss).not.toContain("var(--admin-focus)");
    expect(kitCss.match(/--adm-focus:/g)?.length).toBe(2);
  });
});

describe("fix round 1: tokens in shipped CSS (visual #12, queue K4)", () => {
  it("paints both warning dots from the token, with no amber literal", () => {
    expect(kitCss).toContain("background: var(--adm-warning-dot)");
    expect(kitCss).not.toMatch(/#d97706/i);
    expect(kitCss).toContain("--adm-warning-dot: #b45309");
    expect(kitCss).toContain("--adm-warning-dot: #f0b35c");
  });

  it("defines a visible track token in both themes", () => {
    expect(kitCss.match(/--adm-track:/g)?.length).toBe(2);
  });
});

describe("fix round 1: toolbar help (queue K5, lessons #1)", () => {
  it("never renders a loose toolbar HelpTip and routes legacy ids into popovers", () => {
    const html = renderToStaticMarkup(
      h(PageToolbar, {
        label: "Filters",
        filterHelpId: "ui-kit.status-filter",
        sortHelpId: "ui-kit.search",
        filter: h(FilterMenu, { groups: [], onClear: () => {} }),
        sort: h(SortMenu, {
          options: [{ value: "a", label: "A" }],
          value: "a",
          onChange: () => {},
        }),
      }),
    );
    expect(html).not.toContain("adm-help-tip");
  });

  it("keeps the compact toolbar to search plus one control row", () => {
    expect(kitCss).toContain(".adm-toolbar--compact .adm-page-toolbar__search");
    expect(kitCss).toContain(".adm-toolbar--compact .adm-page-toolbar__primary");
    expect(kitCss).toContain("justify-self: end");
  });
});

describe("fix round 1: money and pagination (adversary F6, queue K6)", () => {
  it("formats display money the ART way and keeps the cents helper", () => {
    expect(formatMoneyDisplay(1150000)).toBe("₱11,500.00");
    expect(formatMoneyDisplay(null)).toBe("");
    expect(formatMoneyCents(12345)).toBe("123.45");
  });

  it("surfaces unparseable money input as an error instead of erasing it", () => {
    expect(fieldsSrc).toContain("parseError");
    expect(fieldsSrc).toContain("Enter an amount like 115.00.");
    expect(fieldsSrc).toContain("minCents");
    expect(fieldsSrc).toContain("allowNegative");
  });

  it("sizes pagination as 14/20 muted meta with 40/44 controls", () => {
    expect(kitCss).toContain(".adm-pagination__info");
    expect(kitCss).toContain(".adm-pagination .admin-kit-button");
    expect(kitCss).toContain("min-height: var(--adm-control-h)");
  });
});

describe("fix round 1: help, legacy and shell edges (visual #15, F10, F11, F8)", () => {
  it("tells officers what test mode changes", () => {
    const entry = shellHelp["shell.testMode"];
    expect(entry?.changes?.length).toBeGreaterThan(0);
    expect(entry?.changes?.join(" ")).toContain("never leave this computer");
  });

  it("honours an explicit termHref and documents the dashboard landing rule", () => {
    expect(shellSrc).toContain("const termLink = termHref;");
    expect(shellSrc).toContain("Dashboard is the shell landing page");
  });

  it("anchors the sidebar marker to the current navigation item in CSS", () => {
    expect(shellSrc).toMatch(/aria-current="page"[\s\S]*?className="admin-nav-item is-active"/);
    expect(kitCss).toMatch(/\.admin-nav-item\s*\{\s*position: relative;/);
    const marker = kitCss.match(/\.admin-nav-item\.is-active::before\s*\{([^}]+)\}/)?.[1];
    expect(marker).toContain('content: "";');
    expect(marker).toContain("position: absolute;");
    expect(marker).toContain("inset-block: 0;");
    expect(marker).toContain("margin-block: auto;");
    expect(marker).toContain("pointer-events: none;");
  });

  it("keeps route-change focus out of open kit dialogs", () => {
    expect(shellSrc).toContain(".adm-dialog[open]");
  });

  it("drops dead override selectors and the non-token blue", () => {
    expect(overridesCss).not.toContain(".stat-label");
    expect(overridesCss).not.toContain(".eyebrow");
    expect(overridesCss).not.toContain("var(--admin-blue)");
  });

  it("announces per live region with an unmount flush", () => {
    expect(statesSrc).toContain("useRef<ReturnType<typeof setTimeout> | null>(null)");
    expect(statesSrc).toContain("timerRef.current = setTimeout");
    expect(statesSrc).not.toContain("let announceTimer");
  });
});

describe("lens-5 lane A shell and editor fixes", () => {
  it("keeps topbar free of overflow:hidden and backdrop-filter while truncating title", () => {
    const kitTopbar = kitCss.match(/\.admin-shell\s+\.admin-topbar\s*\{([^}]+)\}/)?.[1] ?? "";
    expect(kitTopbar).not.toContain("overflow: hidden");
    expect(foundationCss).not.toMatch(/\.admin-shell\s+\.admin-topbar\s*\{[^}]*backdrop-filter/);
    expect(kitCss).toMatch(/\.admin-shell\s+\.admin-topbar-title\s*\{[^}]*overflow:\s*hidden/);
  });

  it("shares one offline-aware SignOutForm, guards term chip, and names the brand cleanly", () => {
    expect(shellSrc).toContain("function SignOutForm(");
    expect(shellSrc.match(/<SignOutForm\b/g)?.length).toBe(2);
    expect(shellSrc).toContain('<GuardedLink\n                      className="admin-term-chip"');
    expect(shellSrc).toMatch(
      /<GuardedLink\s+href="\/admin"\s+className="brand"\s+aria-label="FTE-SSC Officer workspace dashboard"/,
    );
    expect(shellSrc).toContain("<FteSscMark decorative />");
    expect(kitCss).toContain(".admin-shell :is(a, button).admin-term-chip");
  });

  it("eliminates fractional viewport seams and orders editor savebar below tours and toasts", () => {
    const editorCss = readFileSync("styles/admin-page-project-editor.css", "utf8");
    expect(kitCss).not.toMatch(/max-width:\s*(767|1023)px/);
    expect(foundationCss).not.toMatch(/max-width:\s*(767|1023)px/);
    expect(editorCss).not.toMatch(/max-width:\s*(767|1023)px/);
    expect(editorCss).toMatch(/\.admin-shell\s+\.project-editor-savebar\s*\{[^}]*z-index:\s*40;/);
    expect(editorCss).not.toContain("z-index: 1101");
  });

  it("gives admin error and not-found boundaries a title without adding a second h1", () => {
    const notFoundSrc = readFileSync("app/(admin)/admin/not-found.tsx", "utf8");
    const errorSrc = readFileSync("app/(admin)/admin/error.tsx", "utf8");
    const msgErrorSrc = readFileSync("app/(admin)/admin/messages/error.tsx", "utf8");
    for (const src of [notFoundSrc, msgErrorSrc]) {
      expect(src).toContain("<PageTitle");
    }
    for (const src of [notFoundSrc, errorSrc, msgErrorSrc]) {
      expect(src).not.toContain("<h1");
    }
    expect(errorSrc).toContain('aria-labelledby="admin-error-title"');
    expect(errorSrc).toMatch(/<h2[^>]+id="admin-error-title"[^>]+tabIndex=\{-1\}/);
  });

  it("keeps dark-mode /access submit hover contrast high enough in cascade", () => {
    const dialogsCss = readFileSync("styles/public-dialogs.css", "utf8");
    const publicCss = readFileSync("styles/public-experience.css", "utf8");
    expect(dialogsCss).toContain(':root[data-theme="dark"]');
    expect(dialogsCss).toContain(".public-access-submit:not(:disabled):is(:hover, :active)");
    expect(publicCss).toContain(
      '[data-theme="dark"] .public-access-submit:not(:disabled):is(:hover, :active)',
    );
  });
});
