import { chromium } from "@playwright/test";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertBoostAuditCheckoutRoot,
  captureOptionalBoostSection,
  closeBoostBrowserOnExit,
  createBoostAuditRunDir,
} from "./boost-audit-output.mjs";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));

function getAdminCookie(checkoutRoot = REPO_ROOT) {
  try {
    let content = "";
    const envPath = path.join(checkoutRoot, ".env");
    const envLocalPath = path.join(checkoutRoot, ".env.local");
    if (existsSync(envPath)) content = readFileSync(envPath, "utf8");
    else if (existsSync(envLocalPath)) content = readFileSync(envLocalPath, "utf8");
    const getVar = (key) => {
      const match = content.match(new RegExp(`^${key}=(.*)$`, "m"));
      return match ? match[1].trim().replaceAll("\\$", "$") : process.env[key];
    };
    const username = getVar("LOCAL_ADMIN_USERNAME");
    const passwordHash = getVar("LOCAL_ADMIN_PASSWORD_HASH");
    const secret = getVar("LOCAL_ADMIN_SESSION_SECRET");
    const origin = getVar("LOCAL_ADMIN_ORIGIN") || "http://localhost:3002";
    if (!username || !passwordHash || !secret) return null;

    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        version: 1,
        subject: "admin",
        issued: now,
        expires: now + 3600,
        nonce: randomBytes(16).toString("hex"),
      }),
    ).toString("base64url");
    const sig = createHmac("sha256", Buffer.from(secret, "hex"))
      .update(`${username}\n${passwordHash}\n${origin}\n${payload}`)
      .digest("hex");
    return `${payload}.${sig}`;
  } catch {
    return null;
  }
}

export async function runBoostVisualAudit({
  cwd = process.cwd(),
  checkoutRoot = REPO_ROOT,
  launchBrowser = () =>
    chromium.launch({
      executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      headless: true,
    }),
  readAdminCookie = () => getAdminCookie(checkoutRoot),
  log = (message) => console.log(message),
} = {}) {
  assertBoostAuditCheckoutRoot(cwd, checkoutRoot);
  const runDir = createBoostAuditRunDir(checkoutRoot);
  log(`Boost audit output directory: ${runDir}`);

  const shot = (filename) => path.join(runDir, filename);
  const browser = await launchBrowser();

  await closeBoostBrowserOnExit(
    async () => {
      // 1. Desktop captures
      {
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          deviceScaleFactor: 2,
        });
        await closeBoostBrowserOnExit(
          async () => {
            const page = await context.newPage();
            await page.goto("http://localhost:3002/", { waitUntil: "networkidle" });
            await page.waitForTimeout(1000);

            // Full homepage
            await page.screenshot({ path: shot("desktop-home-full.png"), fullPage: true });

            // Hero viewport
            await page.screenshot({ path: shot("desktop-hero.png") });

            // Projects section (optional)
            await captureOptionalBoostSection({
              page,
              selector:
                "#projects, [data-section='projects'], .council-projects, section:has(h2:has-text('Projects'))",
              runDir,
              filename: "desktop-projects.png",
              log,
            });

            // Spending section (optional)
            await captureOptionalBoostSection({
              page,
              selector:
                "#spending, [data-section='spending'], section:has(h2:has-text('Spending'))",
              runDir,
              filename: "desktop-spending.png",
              log,
            });

            // Documents section (optional)
            await captureOptionalBoostSection({
              page,
              selector:
                "#documents, [data-section='documents'], section:has(h2:has-text('Documents'))",
              runDir,
              filename: "desktop-documents.png",
              log,
            });

            // Officers section (optional)
            await captureOptionalBoostSection({
              page,
              selector:
                "#officers, [data-section='officers'], section:has(h2:has-text('Officers'))",
              runDir,
              filename: "desktop-officers.png",
              log,
            });

            // Project detail
            await page.goto(
              "http://localhost:3002/projects/project-basa?term=ay-2026-2027-first-semester",
              { waitUntil: "networkidle" },
            );
            await page.waitForTimeout(800);
            await page.screenshot({ path: shot("desktop-project-detail.png"), fullPage: true });
          },
          () => context.close(),
        );
      }

      // 2. Mobile captures
      {
        const context = await browser.newContext({
          viewport: { width: 393, height: 852 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
        });
        await closeBoostBrowserOnExit(
          async () => {
            const page = await context.newPage();
            await page.goto("http://localhost:3002/", { waitUntil: "networkidle" });
            await page.waitForTimeout(1000);

            // Full homepage mobile
            await page.screenshot({ path: shot("mobile-home-full.png"), fullPage: true });

            // Hero mobile
            await page.screenshot({ path: shot("mobile-hero.png") });

            // Mobile spending (optional)
            await captureOptionalBoostSection({
              page,
              selector:
                "#spending, [data-section='spending'], section:has(h2:has-text('Spending'))",
              runDir,
              filename: "mobile-spending.png",
              log,
            });

            // Mobile documents (optional)
            await captureOptionalBoostSection({
              page,
              selector:
                "#documents, [data-section='documents'], section:has(h2:has-text('Documents'))",
              runDir,
              filename: "mobile-documents.png",
              log,
            });

            // Mobile officers (optional)
            await captureOptionalBoostSection({
              page,
              selector:
                "#officers, [data-section='officers'], section:has(h2:has-text('Officers'))",
              runDir,
              filename: "mobile-officers.png",
              log,
            });
          },
          () => context.close(),
        );
      }

      // 3. Admin captures
      {
        const token = readAdminCookie();
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          deviceScaleFactor: 2,
        });
        await closeBoostBrowserOnExit(
          async () => {
            if (token) {
              await context.addCookies([
                {
                  name: "fte-local-admin",
                  value: token,
                  url: "http://localhost:3002",
                },
              ]);
            }
            const page = await context.newPage();
            await page.goto("http://localhost:3002/admin", { waitUntil: "networkidle" });
            await page.waitForTimeout(1000);
            await page.screenshot({ path: shot("admin-dashboard.png"), fullPage: true });

            await page.goto("http://localhost:3002/admin/finances", { waitUntil: "networkidle" });
            await page.waitForTimeout(800);
            await page.screenshot({ path: shot("admin-finances.png"), fullPage: true });

            await page.goto("http://localhost:3002/admin/projects", { waitUntil: "networkidle" });
            await page.waitForTimeout(800);
            await page.screenshot({ path: shot("admin-projects.png"), fullPage: true });

            await page.goto("http://localhost:3002/admin/records", { waitUntil: "networkidle" });
            await page.waitForTimeout(800);
            await page.screenshot({ path: shot("admin-documents.png"), fullPage: true });

            await page.goto("http://localhost:3002/admin/officers", { waitUntil: "networkidle" });
            await page.waitForTimeout(800);
            await page.screenshot({ path: shot("admin-officers.png"), fullPage: true });
          },
          () => context.close(),
        );
      }
    },
    () => browser.close(),
  );

  log("Visual audit captures completed successfully.");
  return { runDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBoostVisualAudit().catch((err) => {
    console.error("Capture failed:", err);
    process.exitCode = 1;
  });
}
