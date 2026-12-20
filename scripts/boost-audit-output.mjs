import { mkdirSync as fsMkdirSync, mkdtempSync as fsMkdtempSync } from "node:fs";
import path from "node:path";

export function assertBoostAuditCheckoutRoot(cwd, checkoutRoot) {
  if (path.resolve(cwd) !== path.resolve(checkoutRoot)) {
    throw new Error(
      "Run capture-visual-audit.mjs from the repository checkout root so local config and run output match.",
    );
  }
}

export function createBoostAuditRunDir(
  checkoutRoot,
  { mkdirSync = fsMkdirSync, mkdtempSync = fsMkdtempSync } = {},
) {
  const baseDir = path.join(checkoutRoot, "tmp", "boost-audit");
  mkdirSync(baseDir, { recursive: true });
  return mkdtempSync(path.join(baseDir, "run-"));
}

export async function captureOptionalBoostSection({
  page,
  selector,
  runDir,
  filename,
  log = (message) => console.log(message),
}) {
  const element = await page.$(selector);
  if (!element) {
    log(`Skipped optional capture ${filename}: selector not found.`);
    return { status: "skipped", file: null };
  }
  await element.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await element.screenshot({ path: path.join(runDir, filename) });
  return { status: "captured", file: filename };
}

export async function closeBoostBrowserOnExit(work, closeBrowser) {
  let primaryError;
  let hasPrimaryError = false;
  let result;
  try {
    result = await work();
  } catch (error) {
    primaryError = error;
    hasPrimaryError = true;
  }

  let closeError;
  let hasCloseError = false;
  if (typeof closeBrowser === "function") {
    try {
      await closeBrowser();
    } catch (error) {
      closeError = error;
      hasCloseError = true;
    }
  }

  if (hasPrimaryError) throw primaryError;
  if (hasCloseError) throw closeError;
  return result;
}
