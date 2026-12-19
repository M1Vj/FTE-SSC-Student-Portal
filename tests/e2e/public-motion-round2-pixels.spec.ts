import { test, expect } from "@playwright/test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Local pixel evidence requires the owner's uncommitted capture script and images.
test.skip(!!process.env.CI, "local evidence capture; not a CI gate");
test.skip(
  !existsSync(resolve(process.cwd(), "tmp/admin-loop/public-lock-capture.mjs")) ||
    !existsSync(resolve(process.cwd(), "tmp/admin-loop/shots-PUBM/round2/pixels-before")),
  "needs the local capture script and baseline images",
);

const stage = process.env.PUBM_R2_STAGE ?? "after";
const dir = resolve(process.cwd(), `tmp/admin-loop/shots-PUBM/round2/pixels-${stage}`);

/**
 * Round-3 review: this gate previously only captured. It now compares every
 * capture against the pre-change baseline and fails when a difference appears
 * outside a region with a named owner, so the pixel lock can actually fail.
 *
 * Allowed regions, each with the lane that owns it:
 *  - the bottom 520px of the page is the shared public footer (SET P11 footer
 *    typography plus sandbox footer settings);
 *  - the two captures listed in NAMED_CONTENT are the remaining explained
 *    differences (PUBF mobile breadcrumb, PUBF project photograph).
 */
const NAMED_CONTENT: Record<string, string> = {
  "390-dark_events_future_teachers_learning_day.png": "PUBF P12 mobile breadcrumb title hidden",
  "1440-dark_projects.png": "project photograph raster variance, escalated to PUBF",
};
const FOOTER_BAND = 520;

test("R2 unchanged public resting pixel lock", async ({ page }) => {
  test.setTimeout(900_000);
  process.argv[2] = dir;
  const capture = "../../tmp/admin-loop/public-lock-capture.mjs";
  await import(capture);

  const beforeDir = resolve(process.cwd(), "tmp/admin-loop/shots-PUBM/round2/pixels-before");
  const names = readdirSync(beforeDir).filter((n) => n.endsWith(".png"));
  expect(names.length, "baseline captures").toBeGreaterThan(0);

  const offenders: string[] = [];
  const checked: string[] = [];
  for (const name of names) {
    const before = readFileSync(resolve(beforeDir, name)).toString("base64");
    let after: string;
    try {
      after = readFileSync(resolve(dir, name)).toString("base64");
    } catch {
      offenders.push(`${name}: no capture in pixels-${stage}`);
      continue;
    }
    const box = await page.evaluate(
      async ([a, b]) => {
        const load = (src: string) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error("decode"));
            img.src = `data:image/png;base64,${src}`;
          });
        const [first, second] = await Promise.all([load(a), load(b)]);
        const height = Math.min(first.height, second.height);
        const width = Math.min(first.width, second.width);
        const read = (img: HTMLImageElement) => {
          const c = document.createElement("canvas");
          c.width = width;
          c.height = height;
          const ctx = c.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(img, 0, 0);
          return ctx.getImageData(0, 0, width, height).data;
        };
        const p = read(first);
        const q = read(second);
        let minX = width,
          maxX = -1,
          minY = height,
          maxY = -1;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            // 12/255 per channel keeps antialiasing noise out of the box.
            if (
              Math.abs(p[i] - q[i]) > 12 ||
              Math.abs(p[i + 1] - q[i + 1]) > 12 ||
              Math.abs(p[i + 2] - q[i + 2]) > 12
            ) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        return {
          height,
          minX,
          maxX,
          minY,
          maxY,
          identical: maxX < 0,
          deltaHeight: first.height - second.height,
        };
      },
      [before, after],
    );
    checked.push(name);
    if (box.identical) continue;
    const inFooter = box.minY >= box.height - FOOTER_BAND;
    if (inFooter || NAMED_CONTENT[name]) continue;
    offenders.push(
      `${name}: diff bbox x[${box.minX},${box.maxX}] y[${box.minY},${box.maxY}] of ${box.height}px height (page height delta ${box.deltaHeight}px) is outside the footer band and has no named owner`,
    );
  }
  // Recorded either way so a failure carries the full audit.
  console.log(`pixel lock: ${checked.length} captures compared, ${offenders.length} unexplained`);
  expect(offenders, "unexplained public resting differences").toEqual([]);
});
