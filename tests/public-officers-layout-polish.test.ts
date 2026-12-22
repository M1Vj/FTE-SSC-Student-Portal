import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const officersCss = readFileSync(resolve(process.cwd(), "styles/reference-officers.css"), "utf8");
const patternsCss = readFileSync(resolve(process.cwd(), "src/design-system/patterns.css"), "utf8");
const sectionSystemCss = readFileSync(
  resolve(process.cwd(), "styles/public-section-system.css"),
  "utf8",
);

const homeCss = readFileSync(resolve(process.cwd(), "styles/public-home.css"), "utf8");
const footerCss = readFileSync(resolve(process.cwd(), "styles/public-footer.css"), "utf8");

describe("officers card, attendance drawer, and footer spacing polish (Q2, Q8, Q3, Q4, Q5)", () => {
  it("puts the name, role and attendance under the portrait in normal flow (Q2 + Q8)", () => {
    expect(homeCss).toMatch(/\.officers-grid \.officer-card\s*\{[^}]*position:\s*relative;/s);
    expect(homeCss).toMatch(
      /\.officers-grid \.portrait-wrap\s*\{[^}]*aspect-ratio:[^}]*overflow:\s*hidden;/s,
    );
    // The bar belongs to its card at every size: never hidden, moved or absolutely placed.
    expect(homeCss).not.toMatch(
      /\.attendance-row[^{]*\{[^}]*(?:visibility:\s*hidden|position:\s*absolute|display:\s*none)/s,
    );
    expect(officersCss).not.toContain("--identity-engage");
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
    expect(sectionSystemCss).toMatch(/#officers\) \{[^}]*padding-bottom:\s*0;/s);
    expect(footerCss).toMatch(/\.public-footer\s*\{[^}]*margin-top:\s*var\(--section-space/s);
  });

  it("shows every role at one size, with long names and roles free to wrap", () => {
    expect(homeCss).toMatch(/\.officers-grid \.role\s*\{/);
    expect(homeCss).not.toMatch(
      /\.officers-grid \.role[^{]*\{[^}]*(?:scale\(|text-overflow|nowrap)/s,
    );
    expect(homeCss).not.toMatch(/\.officer-name-link[^{]*\{[^}]*(?:text-overflow|nowrap)/s);
  });
});
