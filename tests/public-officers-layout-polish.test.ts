import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const officersCss = ["styles/reference-officers-base.css", "styles/reference-officers.css"]
  .map((path) => readFileSync(resolve(process.cwd(), path), "utf8"))
  .join("\n");
const patternsCss = readFileSync(resolve(process.cwd(), "src/design-system/patterns.css"), "utf8");
const sectionSystemCss = readFileSync(
  resolve(process.cwd(), "styles/public-section-system.css"),
  "utf8",
);

describe("officers card, attendance drawer, and footer spacing polish (Q2, Q8, Q3, Q4, Q5)", () => {
  it("stacks portrait card identity dynamically above an in-flow bottom-aligned attendance row (Q2 + Q8)", () => {
    expect(patternsCss).toMatch(
      /#officersRail \.officer-card \.card-copy\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*justify-content:\s*flex-end;[^}]*height:\s*auto;/s,
    );
    expect(patternsCss).toMatch(
      /#officersRail \.officer-card:not\(\.is-active\) \.attendance-row\s*\{[^}]*visibility:\s*hidden !important;[^}]*pointer-events:\s*none !important;/s,
    );
    expect(officersCss).not.toContain("-104px");
    expect(officersCss).toMatch(
      /\.public-officers-section #officersRail \.officer-card \.identity\s*\{[^}]*position:\s*relative;[^}]*translateY\(calc\(\(1 - var\(--identity-engage, 0\)\) \* 48px\)\)/s,
    );
    expect(officersCss).toMatch(
      /\.public-officers-section #officersRail \.officer-card \.attendance-row\s*\{[^}]*position:\s*relative;[^}]*bottom:\s*auto;/s,
    );
    expect(sectionSystemCss).toMatch(
      /\.reference-shell #officersRail \.officer-card \.attendance-row\s*\{[^}]*position:\s*relative;[^}]*bottom:\s*auto;/s,
    );
  });

  it("removes the top border on Meeting attendance header while keeping the bottom border, dropdown separator, and dark-mode color (Q3)", () => {
    expect(officersCss).toMatch(
      /\.public-officers-section \.attendance-list-head\s*\{[^}]*border-top:\s*0;[^}]*border-bottom:\s*1px solid #e1e9f7;/s,
    );
    expect(patternsCss).toMatch(/\.attendance-list-head\s*\{[^}]*border-top:\s*0;/s);
    expect(officersCss).toMatch(
      /\.public-officers-section \.attendance-disclosure\.is-open \.attendance-panel\s*\{[^}]*border-top-color:\s*#dbe6f7;/s,
    );
    expect(officersCss).toMatch(
      /\[data-theme="dark"\]\s+\.public-officers-section\s+:is\([^)]*\.attendance-list-head[^)]*\)\s*\{[^}]*border-color:\s*#38516f;/s,
    );
  });

  it("keeps attendance item dates inline to the left of the status pill at tablet/mobile and wraps safely at 320px (Q4)", () => {
    const mobileBlock = officersCss.match(
      /@media \(max-width: 700px\) \{[\s\S]*?\.public-officers-section \.attendance-item \{([\s\S]*?)\n\}/,
    );
    expect(mobileBlock).not.toBeNull();
    expect(mobileBlock![0]).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) auto auto;/);
    expect(mobileBlock![0]).not.toMatch(/grid-row:\s*1 \/ span 2;/);
    expect(officersCss).toMatch(
      /\.public-officers-section \.attendance-item-date\s*\{[^}]*justify-self:\s*end;[^}]*white-space:\s*nowrap;/s,
    );
    expect(officersCss).toMatch(
      /@media \(max-width: 380px\)\s*\{[\s\S]*?\.public-officers-section \.attendance-item-meta\s*\{[^}]*grid-column:\s*1 \/ -1;/,
    );
  });

  it("removes excessive officers-to-footer gap across viewports (Q5)", () => {
    expect(patternsCss).not.toMatch(/\.officers-section\s*\{[^}]*min-height:\s*100svh;/s);
    expect(patternsCss).toMatch(/\.officers-section\s*\{[^}]*min-height:\s*0;/s);
    expect(officersCss).toMatch(/\.public-officers-section\s*\{[^}]*min-height:\s*0;/s);
    expect(officersCss).toMatch(
      /\.reference-shell\.reference-shell #officers \.officers-controls\s*\{[^}]*bottom:\s*0;/s,
    );
    expect(officersCss).toMatch(
      /@media \(max-width: 900px\)\s*\{[\s\S]*?\.reference-shell\.reference-shell #officers \.officers-controls\s*\{[^}]*bottom:\s*0;/,
    );
    expect(sectionSystemCss).toMatch(
      /@media \(hover: none\), \(pointer: coarse\), \(max-width: 767px\)\s*\{[\s\S]*?\.reference-shell > \.public-footer\s*\{[^}]*margin-top:\s*0;/,
    );
  });

  it("enlarges off-center officer position titles and restores normal scale when centered", () => {
    const engine = readFileSync(
      resolve(process.cwd(), "src/components/public/officers/officers.engine.ts"),
      "utf8",
    );
    expect(officersCss).toMatch(
      /\.public-officers-section #officersRail \.officer-card \.role\s*\{[^}]*transform-origin:\s*center bottom;[^}]*scale\(calc\(1 \+ \(1 - var\(--identity-engage, 0\)\) \* 0\.68\)\);/s,
    );
    expect(officersCss).toMatch(
      /\.public-officers-section #officersRail \.officer-card\.is-active \.role\s*\{[^}]*scale\(calc\(1 \+ \(1 - var\(--identity-engage, 1\)\) \* 0\.68\)\);/s,
    );
    expect(engine).toContain('role: card.querySelector<HTMLElement>(".role")');
    expect(engine).toContain(
      "role.style.transform = `translateY(${((1 - engage) * -6).toFixed(2)}px) scale(${(1 + (1 - engage) * 0.68).toFixed(4)})`",
    );
  });
});
