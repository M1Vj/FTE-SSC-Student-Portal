import { it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { ClearancePrint } from "../src/components/admin/clearance/clearance-print";
import type { ClearancePrintData } from "../src/domain/clearance-print";
const css = readFileSync(new URL("../styles/clearance-print.css", import.meta.url), "utf8");
it("uses a named 8.5 by 13 page and hides stale previews in print media", () => {
  expect(css).toMatch(/@page clearance-slip\s*\{\s*size: 8\.5in 13in;/);
  expect(css).not.toMatch(/@page\s*\{/);
  expect(css).toContain('.clearance-print-view:not([data-print-ready="true"]) .clearance-print');
  expect(css).toContain("display: none !important");
  expect(css).toMatch(/\.clearance-print__signoff\s*\{[^}]*break-inside: avoid;/);
});
it.each(["normal", "long", "maximum"])(
  "preserves full %s synthetic paper content, allowing explicit pagination",
  (scenario) => {
    const count = scenario === "maximum" ? 20 : 4;
    const data: ClearancePrintData = {
      caseId: "00000000-0000-4000-8000-000000000001",
      revision: 42,
      termLabel: scenario === "normal" ? "First Semester AY 2026-2027" : "T".repeat(200),
      student: {
        name: scenario === "normal" ? "Synthetic Student One" : "N".repeat(200),
        id: "SYNTHETIC-001",
        programAndYear:
          scenario === "normal" ? "Bachelor of Example Education · Year 2" : "P".repeat(403),
        faculty: "Faculty of Teacher Education",
      },
      finances: { collectiblesCents: 20000, balanceCents: null, finesCents: null },
      signoffRoles: Array.from(
        { length: count },
        (_, i) => `Office ${i + 1} ${scenario === "normal" ? "" : "W".repeat(175)} END-${i + 1}`,
      ),
      review: {
        checkedAt: "2026-11-10T00:00:00.000Z",
        status: "needs_review",
        requirements: Array.from(
          { length: scenario === "normal" ? 2 : scenario === "long" ? 20 : 100 },
          (_, i) => ({
            id: `requirement-${i + 1}`,
            label: `Requirement ${i + 1} ${scenario === "normal" ? "" : "R".repeat(460)} END-REQ-${i + 1}`,
            status: "unknown",
            stale: false,
          }),
        ),
        signoffs: [],
      },
    };
    data.review!.signoffs = data.signoffRoles.map((role) => ({ role, status: "missing" }));
    const markup = renderToStaticMarkup(createElement(ClearancePrint, { data }));
    expect(markup.match(/Awaiting sign-off/g)).toHaveLength(count);
    expect(markup.match(/class="clearance-print__signoff"/g)).toHaveLength(count);
    expect(markup).toContain(`END-${count}`);
    expect(markup).toContain(`END-REQ-${data.review!.requirements.length}`);
    if (process.env.CLEARANCE_PRINT_RENDER_DIR) {
      mkdirSync(process.env.CLEARANCE_PRINT_RENDER_DIR, { recursive: true });
      for (const ready of [true, false])
        writeFileSync(
          `${process.env.CLEARANCE_PRINT_RENDER_DIR}/${scenario}-${ready ? "ready" : "guarded"}.html`,
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Synthetic clearance print test</title><style>${css}</style></head><body><main class="clearance-print-view"${ready ? ' data-print-ready="true"' : ""}><p class="clearance-print-guard">Use Refresh and print to retrieve a fresh authorized copy.</p>${markup}</main></body></html>`,
        );
    }
  },
);
