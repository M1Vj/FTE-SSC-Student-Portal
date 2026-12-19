import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FteSscMark } from "@/components/brand/fte-ssc-mark";

const assetPath = resolve(process.cwd(), "public/brand/fte-ssc-mark.svg");
const sourceDimensions = { width: 2597, height: 2755 };

function attribute(markup: string, name: string): string | undefined {
  return markup.match(new RegExp(`${name}="([^"]*)"`))?.[1];
}

function pathData(markup: string): string[] {
  return [...markup.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map((match) => match[1]);
}

describe("FTE-SSC monochrome mark", () => {
  it("ships a true vector asset with source proportions and currentColor-only fills", () => {
    const asset = readFileSync(assetPath, "utf8");
    const viewBox = attribute(asset, "viewBox");
    const values = viewBox?.split(/\s+/).map(Number);

    expect(asset).not.toMatch(/<(?:image|foreignObject)\b/i);
    expect(asset).not.toMatch(/(?:data:image|base64|\.png\b)/i);
    expect(asset).toMatch(/<path\b[^>]*\bd="[^"]+/);
    expect(asset.match(/\bfill="([^"]+)"/g)?.every((fill) => fill === 'fill="currentColor"')).toBe(
      true,
    );
    expect(values).toHaveLength(4);
    expect(values?.slice(0, 2)).toEqual([0, 0]);
    expect(values?.[2]).toBe(sourceDimensions.width);
    expect(values?.[3]).toBe(sourceDimensions.height);
    expect((values?.[2] ?? 0) / (values?.[3] ?? 1)).toBeCloseTo(
      sourceDimensions.width / sourceDimensions.height,
      5,
    );
  });

  it("keeps the inline component path synchronized with the public asset", () => {
    const asset = readFileSync(assetPath, "utf8");
    const rendered = renderToStaticMarkup(createElement(FteSscMark, { decorative: true }));

    expect(pathData(rendered)).toEqual(pathData(asset));
    expect(attribute(rendered, "viewBox")).toBe(attribute(asset, "viewBox"));
    expect(
      rendered.match(/\bfill="([^"]+)"/g)?.every((fill) => fill === 'fill="currentColor"'),
    ).toBe(true);
  });

  it("marks decorative instances as hidden without an image role", () => {
    const rendered = renderToStaticMarkup(
      createElement(FteSscMark, { className: "size-6", decorative: true }),
    );

    expect(attribute(rendered, "class")).toBe("size-6");
    expect(attribute(rendered, "aria-hidden")).toBe("true");
    expect(attribute(rendered, "data-fte-mark")).toBe("decorative");
    expect(attribute(rendered, "role")).toBeUndefined();
    expect(rendered).not.toMatch(/<title\b/);
  });

  it("gives named instances an accessible, uniquely identified title", () => {
    const rendered = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(FteSscMark),
        createElement(FteSscMark, { title: "Student council" }),
      ),
    );
    const titleIds = [...rendered.matchAll(/<title\b[^>]*\bid="([^"]+)"/g)].map(
      (match) => match[1],
    );

    expect(rendered).toContain(">FTE-SSC</title>");
    expect(rendered).toContain(">Student council</title>");
    expect(titleIds).toHaveLength(2);
    expect(new Set(titleIds).size).toBe(2);
    expect(titleIds.every((id) => /^[:_].+-title$/.test(id))).toBe(true);
    expect(attribute(rendered, "role")).toBe("img");
    expect(rendered.match(/aria-labelledby="([^"]+)"/g)).toEqual([
      `aria-labelledby="${titleIds[0]}"`,
      `aria-labelledby="${titleIds[1]}"`,
    ]);
    expect(rendered.match(/data-fte-mark="named"/g)).toHaveLength(2);
  });
});
