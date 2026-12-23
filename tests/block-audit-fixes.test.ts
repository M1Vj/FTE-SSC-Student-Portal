import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Block-audit fix contracts (I-01..I-07, I-09..I-11, I-14).
// Source-contract style matches the repo's existing motion/a11y tests:
// assert the shipped code carries the fix, so regressions fail fast.
const css = readFileSync("styles/public-experience.css", "utf8");
const eventsCss = readFileSync("src/design-system/events.css", "utf8");
const provider = readFileSync("src/components/public/theme-provider.tsx", "utf8");
const termSelector = readFileSync("src/components/public/term-selector.tsx", "utf8");
const documentsLibrary = readFileSync("src/components/public/documents-library.tsx", "utf8");
const fundsOverview = readFileSync("src/components/public/funds-overview.tsx", "utf8");
const responsiveDialog = readFileSync("src/components/ui/responsive-dialog.tsx", "utf8");
const feedbackDialog = readFileSync("src/components/public/feedback-dialog.tsx", "utf8");
const officersEngine = readFileSync("src/components/public/officers/officers.engine.ts", "utf8");
const eventsPage = readFileSync("app/(site)/(public)/events/page.tsx", "utf8");
const allProjects = readFileSync("src/components/public/all-projects.tsx", "utf8");
const abstractHero = readFileSync("src/components/public/abstract-hero.tsx", "utf8");
const eventPhoto = readFileSync("src/components/public/event-photo.tsx", "utf8");
const projectImage = readFileSync("src/design-system/project-image.tsx", "utf8");
const accessForm = readFileSync("src/components/public/access-form.tsx", "utf8");
const prototypeButton = readFileSync("src/components/ui/prototype-button.tsx", "utf8");

describe("block audit I-01: dark header variant", () => {
  it("gives the header a solid dark background with bright links", () => {
    expect(css).toContain('[data-theme="dark"] .public-site-header');
    expect(css).toContain("rgb(8 20 38 / 97%)");
    expect(css).toContain('[data-theme="dark"] .public-nav a');
    expect(css).toContain("#d7e3f5");
    expect(css).toContain('[data-theme="dark"] .term-selector-menu');
    expect(css).toContain("#0f2140");
  });
});

describe("block audit I-02: dialog initial focus", () => {
  it("moves focus inside every true modal dialog on open", () => {
    expect(responsiveDialog).toContain("closeButtonRef.current?.focus");
    expect(feedbackDialog).toContain("offsetParent");
    expect(feedbackDialog).toContain("select.focus");
    expect(feedbackDialog).toContain("querySelector");
    expect(fundsOverview).toContain("explorerDialogRef.current");
    expect(fundsOverview).toContain(".funds-explorer-search");
    expect(fundsOverview).toContain(".focus(");
    expect(officersEngine).toContain("dialogClose.focus");
  });

  it("returns focus to the sort trigger when the sort menu closes", () => {
    expect(documentsLibrary).toContain("sortTriggerRef.current?.focus({ preventScroll: true })");
  });
});

describe("block audit I-03: popover roles", () => {
  it("keeps the term selector on the combobox/listbox pattern", () => {
    expect(termSelector).toContain('role="listbox"');
    expect(termSelector).toContain('aria-haspopup="listbox"');
    expect(termSelector).not.toContain('role="dialog"');
  });

  it("exposes the sort popover as a menu of single-select options", () => {
    expect(documentsLibrary).toContain('role="menu"');
    expect(documentsLibrary).toContain('role="menuitemradio"');
    expect(documentsLibrary).toContain("aria-checked={isActive}");
    expect(documentsLibrary).not.toContain('role="dialog"');
  });

  it("announces hover metric/commit popovers as status, not dialogs", () => {
    expect(fundsOverview).toContain('id="metricPopover"');
    expect(fundsOverview).toContain('id="commitPopover"');
    expect(fundsOverview).not.toMatch(
      /id="(metricPopover|commitPopover)"[\s\S]{0,120}role="dialog"/,
    );
  });
});

describe("block audit I-04: pause parity", () => {
  it("mounts the rotating hero on home only; /events has no auto-motion to pause", () => {
    expect(abstractHero).toContain("EventHero");
    expect(eventsPage).not.toContain("EventHero");
    expect(eventsPage).not.toContain("setInterval");
    expect(eventsPage).not.toContain("requestAnimationFrame");
  });
});

describe("block audit I-09: hydration-safe theme init", () => {
  it("initializes theme from the server-safe default and syncs post-hydration", () => {
    expect(provider).toContain('useState<PublicTheme>("system")');
    expect(provider).toContain("readStoredTheme()");
    expect(provider).not.toContain("useState<PublicTheme>(readStoredTheme)");
  });
});

describe("block audit I-11: LCP cover priority", () => {
  it("marks the first events/projects covers eager with fetchPriority", () => {
    expect(eventsPage).toMatch(/priority(?:=\{index === 0\})?/);
    expect(allProjects).toContain("priority={index === 0}");
    expect(eventPhoto).toContain("fetchPriority");
    expect(projectImage).toContain("fetchPriority");
  });
});

describe("block audit I-05/I-14: hero controls", () => {
  it("keeps the all-events pill on an opaque chip clear of avatar scenes", () => {
    expect(eventsCss).toContain(".event-hero-all-events");
    expect(eventsCss).toContain("rgb(4 18 40 / 66%)");
  });
});

describe("element E-BI: button/input/select unification", () => {
  it("wires the legacy access form to the preferred validation contract", () => {
    expect(accessForm).toContain("id={usernameErrorId}");
    expect(accessForm).toContain("id={passwordErrorId}");
    expect(accessForm).toContain("public-access-form-error");
    expect(accessForm.match(/aria-invalid=/g)?.length).toBe(2);
    expect(accessForm.match(/aria-describedby=/g)?.length).toBe(2);
    expect(accessForm).toContain("aria-busy={pending");
    expect(accessForm).toContain("disabled={pending}");
    expect(accessForm).toMatch(/className="public-access-submit"\s+type="submit"/);
  });

  it("keeps the semester trigger on type=button with an empty-list disabled state", () => {
    expect(termSelector).toContain('type="button"');
    expect(termSelector).toContain("disabled={sortedTerms.length === 0}");
    expect(termSelector).toContain('aria-haspopup="listbox"');
  });

  it("passes disabled/type states through the prototype button wrapper", () => {
    expect(prototypeButton).toContain("disabled?: boolean");
    expect(prototypeButton).toContain('type?: "button" | "submit"');
    expect(prototypeButton).toContain("disabled={disabled}");
  });
});
