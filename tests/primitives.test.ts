import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StatusText } from "@/components/ui/primitives";

const tokensPath = resolve(process.cwd(), "src/design-system/tokens.css");

function classAttribute(markup: string): string {
  return markup.match(/class="([^"]*)"/)?.[1] ?? "";
}

describe("StatusText pill canon (absent/present)", () => {
  it("renders Absent with token-bound pill classes", () => {
    const markup = renderToStaticMarkup(createElement(StatusText, { status: "Absent" }));

    expect(markup).toContain("Absent");
    expect(classAttribute(markup)).toMatch(/(?:^|\s)pill(?:\s|$)/);
    expect(classAttribute(markup)).toMatch(/(?:^|\s)absent(?:\s|$)/);
    expect(classAttribute(markup)).toContain("status-absent");
  });

  it("renders Present with token-bound pill classes", () => {
    const markup = renderToStaticMarkup(createElement(StatusText, { status: "Present" }));

    expect(markup).toContain("Present");
    expect(classAttribute(markup)).toMatch(/(?:^|\s)pill(?:\s|$)/);
    expect(classAttribute(markup)).toMatch(/(?:^|\s)present(?:\s|$)/);
    expect(classAttribute(markup)).toContain("status-present");
  });

  it("binds pill absent/present CSS to design tokens (no hardcoded split-brain hex)", () => {
    const css = readFileSync(tokensPath, "utf8");
    const absentBlock = css.match(/\.pill\.absent,[\s\S]*?\{[\s\S]*?\}/)?.[0] ?? "";
    const presentBlock = css.match(/\.pill\.present,[\s\S]*?\{[\s\S]*?\}/)?.[0] ?? "";

    expect(absentBlock).toContain("var(--ds-status-absent-bg)");
    expect(absentBlock).toContain("var(--ds-status-absent-ink)");
    expect(absentBlock).toContain("var(--ds-status-absent-border)");
    expect(absentBlock).not.toMatch(/#ffeaec|#be2935/i);
    expect(presentBlock).toContain("var(--ds-status-completed-bg)");
    expect(presentBlock).toContain("var(--ds-status-completed-ink)");
    expect(presentBlock).toContain("var(--ds-status-completed-border)");
  });

  it("renders Unrecorded neutral (dual-bind kept: pill slug load-bearing)", () => {
    const markup = renderToStaticMarkup(createElement(StatusText, { status: "Unrecorded" }));
    const css = readFileSync(tokensPath, "utf8");
    const unrecordedBlock = css.match(/\.pill\.unrecorded,[\s\S]*?\{[\s\S]*?\}/)?.[0] ?? "";

    expect(markup).toContain("Unrecorded");
    expect(classAttribute(markup)).toMatch(/(?:^|\s)pill(?:\s|$)/);
    expect(classAttribute(markup)).toMatch(/(?:^|\s)unrecorded(?:\s|$)/);
    expect(classAttribute(markup)).toContain("status-unrecorded");
    expect(unrecordedBlock).toContain("var(--ds-status-unrecorded-bg)");
    expect(unrecordedBlock).toContain("var(--ds-status-unrecorded-ink)");
    expect(unrecordedBlock).toContain("var(--ds-status-unrecorded-border)");
    expect(unrecordedBlock).toContain("var(--ds-radius-pill)");
  });
});
