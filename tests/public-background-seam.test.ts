import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { syncFluidCanvasSurfaces } from "../src/components/public/fluid-background";

const root = process.cwd();
const fluidSource = readFileSync(
  resolve(root, "src/components/public/fluid-background.tsx"),
  "utf8",
);
const showcaseCss = readFileSync(resolve(root, "styles/public-showcase.css"), "utf8");
const mobileMemoryCss = readFileSync(resolve(root, "styles/public-mobile-memory.css"), "utf8");
const sectionSystemCss = readFileSync(resolve(root, "styles/public-section-system.css"), "utf8");

describe("public background seam-free composition (Q9)", () => {
  it("resizes offscreen backdrop and composite surfaces even when the visible canvas already has target dimensions", () => {
    // Reproduces React StrictMode double-mount at 989px wide: the DOM canvas keeps
    // its first-mount bitmap (771x702) while remounted offscreen canvases start at 300x150.
    const target = { width: 771, height: 702 };
    const backdrop = { width: 300, height: 150 };
    const composite = { width: 300, height: 150 };

    syncFluidCanvasSurfaces(target, backdrop, composite, 771, 702);

    expect(target).toEqual({ width: 771, height: 702 });
    expect(backdrop).toEqual({ width: 771, height: 702 });
    expect(composite).toEqual({ width: 771, height: 702 });
  });

  it("resizes all three fluid canvas surfaces together across desktop and mobile viewports", () => {
    const viewports: Array<[number, number]> = [
      [1123, 702], // 1440x900 @ 0.78
      [771, 702], // 989x900 @ 0.78
      [519, 624], // 666x800 @ 0.78
      [244, 528], // 393x852 @ 0.62
      [198, 352], // 320x568 @ 0.62
    ];
    const target = { width: 300, height: 150 };
    const backdrop = { width: 300, height: 150 };
    const composite = { width: 300, height: 150 };

    for (const [width, height] of viewports) {
      syncFluidCanvasSurfaces(target, backdrop, composite, width, height);
      expect(target).toEqual({ width, height });
      expect(backdrop).toEqual({ width, height });
      expect(composite).toEqual({ width, height });
    }
  });

  it("keeps FluidBackground resize and compositeOutput wired through syncFluidCanvasSurfaces", () => {
    expect(fluidSource).toContain("syncFluidCanvasSurfaces(canvas, backdrop, composite, w, h);");
    expect(fluidSource).toMatch(
      /function compositeOutput\(\)\s*\{[\s\S]*?syncFluidCanvasSurfaces\(canvas, backdrop, composite, canvas\.width, canvas\.height\);/,
    );
  });

  it("fades brand backdrop glows to transparent inside circle closest-side so no box edge clips", () => {
    for (const modifier of ["--a", "--b", "--c"]) {
      const desktopRule = showcaseCss.match(
        new RegExp(`\\.brand-backdrop-glow${modifier}\\s*\\{([^}]*)\\}`),
      )?.[1];
      expect(desktopRule).toBeDefined();
      expect(desktopRule).toMatch(/radial-gradient\(\s*circle closest-side,/);
      expect(desktopRule).toMatch(/transparent\s+(?:9[0-8]|[1-8]\d)%\s*\)/);

      const mobileRule = mobileMemoryCss.match(
        new RegExp(`\\.reference-shell \\.brand-backdrop-glow${modifier}\\s*\\{([^}]*)\\}`),
      )?.[1];
      expect(mobileRule).toBeDefined();
      expect(mobileRule).toMatch(/radial-gradient\(\s*circle closest-side,/);
      expect(mobileRule).toMatch(/transparent\s+(?:9[0-8]|[1-8]\d)%\s*\)/);
    }
  });

  it("keeps the Projects heading transparent with no inherited .hero backdrop or pseudo-elements", () => {
    expect(sectionSystemCss).toMatch(
      /\.reference-shell \.project-showcase-heading\.hero\s*\{[^}]*background:\s*none;[^}]*box-shadow:\s*none;/s,
    );
    expect(sectionSystemCss).toMatch(
      /\.reference-shell \.project-showcase-heading\.hero::before,\s*\.reference-shell \.project-showcase-heading\.hero::after\s*\{\s*content:\s*none;\s*\}/s,
    );
  });
});
