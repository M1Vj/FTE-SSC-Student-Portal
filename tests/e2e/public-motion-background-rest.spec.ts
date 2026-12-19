import { expect, test } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

// Local differential evidence requires an archived source supplied by the owner.
test.skip(!!process.env.CI, "local evidence capture; not a CI gate");

test("P1 deterministic resting canvas retains the original pixels", async ({ browser }) => {
  const original =
    process.env.PUBM_ORIGINAL_FLUID ?? "tmp/admin-loop/baselines/fluid-background.tsx";
  test.skip(
    !existsSync(original),
    "This differential proof requires the saved PUBM baseline source.",
  );
  const output = "tmp/admin-loop/shots-PUBM/background-rest";
  mkdirSync(output, { recursive: true });
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: width === 390 ? 3 : 1,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      await page.goto("/", { waitUntil: "networkidle" });
      await page.locator("#fluid-bg").evaluate((c) => c.remove());
      const images: string[] = [];
      for (const variant of ["before", "after"] as const) {
        const file = variant === "before" ? original : "src/components/public/fluid-background.tsx";
        const source = readFileSync(file, "utf8");
        const start = source.indexOf("    const canvas = canvasRef.current;");
        const end = source.lastIndexOf("  }, []);");
        expect(start).toBeGreaterThan(0);
        expect(end).toBeGreaterThan(start);
        const body = source
          .slice(start, end)
          .replace(
            "const canvas = canvasRef.current;",
            'const canvas = document.getElementById("fluid-bg") as HTMLCanvasElement;',
          );
        await page.evaluate(() => {
          const state = window as typeof window & { pubmCleanup?: () => void };
          state.pubmCleanup?.();
          document.querySelector("#fluid-bg")?.remove();
          const c = document.createElement("canvas");
          c.id = "fluid-bg";
          c.className = "abstract-background";
          document.body.append(c);
          performance.now = () => 1000;
          let seed = 1;
          Math.random = () => {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
          };
        });
        const script = `window.pubmCleanup=(()=>{
          const FLUID_FRAME_INTERVAL_MS=1000/30;
          const shouldRunFluidBackground=(visible,hidden,reduced,interacting=false)=>visible&&!hidden&&!reduced&&!interacting;
          ${body}
        })();`;
        await page.addScriptTag({
          content: ts.transpileModule(script, {
            compilerOptions: { target: ts.ScriptTarget.ES2022 },
          }).outputText,
        });
        await page.evaluate(async () => {
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        });
        const png = await page
          .locator("#fluid-bg")
          .evaluate((c: HTMLCanvasElement) => c.toDataURL("image/png"));
        images.push(png);
        writeFileSync(
          `${output}/${width}-${variant}.png`,
          Buffer.from(png.split(",")[1], "base64"),
        );
      }
      expect(images[1]).toBe(images[0]);
    } finally {
      await context.close();
    }
  }
});
