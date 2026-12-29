import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { testTempPath } from "../fixtures/temporary-directory";
import { adminLogin } from "./helpers/admin-login.mjs";

const ORIGIN = "http://localhost:3002";
const shirtId = "54b8845d-dd8b-47f6-ae1c-3835c4855aec";
const proof = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQSGgAAAGkAQG5hcRHAAAAAElFTkSuQmCC",
  "base64",
);
const shotDir =
  process.env.PAYMENTS_E2E_SHOT_DIR ?? testTempPath("fte-orc/ux/shots/pay-regression");
const student = () => `2026-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
function controlBorderContrasts(controls: Element[]) {
  const luminance = (color: string) => {
    const rgb = color
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map(Number)
      .map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  return controls
    .filter((control) => control.getBoundingClientRect().width > 0)
    .flatMap((control) => {
      const style = getComputedStyle(control);
      let panel = control.parentElement;
      while (panel && getComputedStyle(panel).backgroundColor === "rgba(0, 0, 0, 0)")
        panel = panel.parentElement;
      return [style.backgroundColor, getComputedStyle(panel!).backgroundColor].map((background) => {
        const border = luminance(style.borderTopColor);
        const fill = luminance(background);
        return (Math.max(border, fill) + 0.05) / (Math.min(border, fill) + 0.05);
      });
    });
}
async function newCollection(page: Page, patch: Record<string, unknown> = {}) {
  const data = await (await page.request.get("/api/admin/payments")).json();
  const base = data.payables.find((p: { id: string }) => p.id === shirtId);
  return (
    await adminAction(page, {
      action: "save_payable",
      payable: {
        ...base,
        id: "",
        version: 0,
        title: "R5 synthetic collection",
        slug: `r5-${randomUUID()}`,
        ...patch,
      },
    })
  ).payable;
}
const baselineVersions = new Map<string, number>();
const details = (id: string) => ({
  payableId: id,
  payableVersion: baselineVersions.get(id) ?? 1,
  identity: {
    studentId: student(),
    name: "Synthetic Payer",
    program: "BSIT",
    year: "3",
    section: "A",
  },
  extras: {},
  lines: [{ variantId: "L-Polo", quantity: 2, unitCents: 1 }],
  methodId: "gcash",
  transactionReference: `TEST-${randomUUID()}`,
  paidCents: 90000,
  totalCents: 1,
  consent: true,
  website: "",
});
async function adminAction(page: Page, value: unknown) {
  const response = await page.request.post("/api/admin/payments", {
    headers: { Origin: ORIGIN },
    data: value,
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
async function submitRequest(
  page: Page,
  input: ReturnType<typeof details>,
  mimeType = "image/png",
  buffer = proof,
) {
  const send = () =>
    page.request.post("/api/pay/submit", {
      headers: { Origin: ORIGIN },
      multipart: {
        details: JSON.stringify(input),
        proof: { name: "synthetic-proof.png", mimeType, buffer },
      },
    });
  const response = await send();
  if (response.status() !== 429) return response;
  // The sandbox deliberately shares one untrusted-proxy client bucket across
  // tests. Retry only a known pre-write rejection after its real rate window.
  await page.waitForTimeout(60_000);
  return send();
}
async function publicShots(page: Page, name: string) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1440])
    for (const theme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(page.locator("header[data-public-shell-ready]")).toHaveAttribute(
        "data-public-shell-ready",
        "true",
      );
      await expect(page.locator("header .public-theme-toggle")).toHaveAttribute(
        "aria-label",
        /^Switch to (light|dark) theme$/,
      );
      const toggle = page.getByRole("button", { name: `Switch to ${theme} theme`, exact: true });
      if (await toggle.count()) await toggle.click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.waitForTimeout(900);
      if (theme === "dark") {
        const colors = await page.locator(".pay-site h1, .pay-site h2").evaluateAll((headings) =>
          headings.map((heading) => {
            const style = getComputedStyle(heading);
            let surface: Element | null = heading;
            while (surface && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)")
              surface = surface.parentElement;
            return {
              foreground: style.color,
              background: surface ? getComputedStyle(surface).backgroundColor : "rgb(0, 0, 0)",
            };
          }),
        );
        const luminance = (color: string) => {
          const rgb = color
            .match(/[\d.]+/g)!
            .slice(0, 3)
            .map(Number)
            .map((v) => {
              const c = v / 255;
              return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
          return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
        };
        for (const color of colors) {
          const a = luminance(color.foreground),
            b = luminance(color.background);
          expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(3);
        }
      }
      await page.screenshot({
        path: `${shotDir}/${name}-${width}-${theme}-r6.png`,
        fullPage: true,
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
}
async function toolbarAction(page: Page, name: string, role: "button" | "link" = "button") {
  const inline = page.getByRole(role, { name, exact: true }).filter({ visible: true });
  if (await inline.count()) return inline.first().click();
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole(role, { name, exact: true }).filter({ visible: true }).first().click();
}
async function adminShots(page: Page, name: string) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shotDir}/${name}-${width}-r6.png`, fullPage: true });
    await writeFile(
      `${shotDir}/${name}-${width}-r6-layout.json`,
      JSON.stringify(
        await page.evaluate(() => ({
          scrollY,
          viewportHeight: innerHeight,
          documentHeight: document.documentElement.scrollHeight,
          chrome: Array.from(
            document.querySelectorAll(
              ".admin-shell__sidebar, .admin-shell__topbar, .admin-sidebar, .admin-topbar",
            ),
          ).map((node) => ({
            className: node.className,
            top: node.getBoundingClientRect().top,
            position: getComputedStyle(node).position,
          })),
        })),
        null,
        2,
      ),
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
}

test.describe("PAY acceptance", () => {
  test.setTimeout(180000);
  test.use({ actionTimeout: 15000 });
  test.beforeAll(async ({ browser }) => {
    await mkdir(shotDir, { recursive: true });
    // Services closes and restores seeded payables between projects, advancing versions.
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await adminLogin(page);
      const response = await page.request.get("/api/admin/payments");
      expect(response.ok()).toBe(true);
      const { payables } = await response.json();
      for (const payable of payables) baselineVersions.set(payable.id, payable.version);
    } finally {
      await context.close();
    }
  });

  test("Scenario: R6 input boundaries contrast in public and cash forms in both themes", async ({
    page,
  }, testInfo) => {
    async function checkControls() {
      const ratios = await page
        .locator('.pay-form input:not([type="checkbox"]), .pay-form select')
        .evaluateAll(controlBorderContrasts);
      expect(ratios.length).toBeGreaterThan(0);
      for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(3);
    }
    await page.goto("/pay/org-shirt");
    async function checkThemes(name: string) {
      for (const width of [390, 1440])
        for (const theme of ["light", "dark"] as const) {
          await page.setViewportSize({ width, height: 1000 });
          await page.evaluate(
            (value) => document.documentElement.setAttribute("data-theme", value),
            theme,
          );
          await page.waitForTimeout(300);
          await checkControls();
          if (testInfo.project.name === "chromium")
            await page.screenshot({
              path: `${shotDir}/${name}-${width}-${theme}-r6.png`,
              fullPage: true,
            });
        }
    }
    await checkThemes("payable-contrast");
    await adminLogin(page);
    await page.goto(`/admin/payments/${shirtId}`);
    await page.getByRole("button", { name: "Record cash", exact: true }).click();
    await checkThemes("admin-cash-contrast");
  });

  test("Scenario: R6 single-unit contribution hides quantity and multi-item order suppresses transfers on invalid quantity", async ({
    page,
  }, testInfo) => {
    await page.goto("/pay/council-contribution");
    await expect(page.locator("output#pay-contribution")).toHaveText("₱50.00");
    await expect(page.locator("#pay-quantity")).toHaveCount(0);
    await expect(page.locator('input[name="paid"]:not([type="hidden"])')).toHaveCount(0);
    await expect(page.locator("#pay-paid-display")).toHaveText("₱50.00");
    await expect(page.locator('input[type="hidden"][name="paid"]')).toHaveValue("50.00");
    await page.getByRole("button", { name: "Check receiving account", exact: true }).click();
    await expect(page.locator(".pay-form .pay-instructions")).toBeVisible();

    await page.goto("/pay/org-shirt");
    await page.getByLabel("Quantity", { exact: true }).fill("0");
    await expect(page.locator(".pay-total")).toContainText("Unavailable");
    await expect(page.locator("#pay-paid-display")).toHaveText("—");
    await expect(page.locator('input[type="hidden"][name="paid"]')).toHaveValue("");
    await expect(page.locator("#pay-paid-help")).toContainText("Check your selection above.");
    await expect(page.locator(".pay-form .pay-instructions, .pay-reveal")).toHaveCount(0);
    if (testInfo.project.name === "chromium") await publicShots(page, "contribution-invalid");
    await page.getByLabel("Quantity", { exact: true }).fill("2");
    await expect(page.locator("#pay-paid-display")).toHaveText("₱900.00");
    await expect(page.locator('input[type="hidden"][name="paid"]')).toHaveValue("900.00");
    await expect(page.locator("#pay-paid-help")).toHaveCount(0);
    await page.getByRole("button", { name: "Check receiving account", exact: true }).click();
    await expect(page.locator(".pay-form .pay-instructions")).toBeVisible();
  });

  test("Scenario: R6 sold-out selection suppresses transfers and permits an available combination", async ({
    page,
  }, testInfo) => {
    await adminLogin(page);
    const all = await (await page.request.get("/api/admin/payments")).json();
    const base = all.payables.find((p: { id: string }) => p.id === shirtId);
    const p = await newCollection(page, {
      variants: base.variants.map((v: { id: string }) => ({
        ...v,
        stock: v.id === "S-Polo" ? 0 : 100,
      })),
    });
    await page.goto(`/pay/${p.slug}`);
    await expect(page.locator(".pay-form").getByRole("alert")).toContainText("sold out");
    await expect(page.getByRole("button", { name: "Submit payment" })).toBeDisabled();
    await expect(page.locator(".pay-form .pay-instructions, .pay-reveal")).toHaveCount(0);
    await expect(page.getByText(/Pay through your GCash/)).toHaveCount(0);
    await expect(page.locator("#pay-paid-display")).toHaveText("—");
    await expect(page.locator('input[type="hidden"][name="paid"]')).toHaveValue("");
    await expect(page.locator("#pay-paid-help")).toContainText("Check your selection above.");
    if (testInfo.project.name === "chromium") await publicShots(page, "sold-out");
    await page.getByRole("combobox", { name: "Type", exact: true }).selectOption("Round");
    await expect(page.getByRole("button", { name: "Submit payment" })).toBeEnabled();
    await page.getByRole("button", { name: "Check receiving account", exact: true }).click();
    await expect(page.locator(".pay-form .pay-instructions")).toBeVisible();
    await expect(page.locator("#pay-paid-display")).toHaveText("₱300.00");
    await expect(page.locator("#pay-paid-help")).toHaveCount(0);
  });

  test("Scenario: R6 stale searches announce empty and populated completion in a persistent status", async ({
    page,
  }, testInfo) => {
    await adminLogin(page);
    const p = await newCollection(page);
    expect((await submitRequest(page, details(p.id))).status()).toBe(201);
    const data = await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json();
    await page.goto(`/admin/payments/${p.id}`);
    await toolbarAction(page, "Release stale holds");
    const dialog = page.getByRole("dialog", { name: "Release stale holds", exact: true });
    const status = dialog.getByRole("status");
    await expect(status).toHaveCount(1);
    await expect(status).toHaveText("");
    await dialog
      .getByRole("button", { name: "Find stale pending submissions", exact: true })
      .click();
    await expect(status).toHaveText("No pending submissions older than 3 days.");
    // Listing-response fixture only; no claim that recent rows became old in the store.
    await page.route(/\/api\/admin\/payments\?.*staleDays=/, async (route) => {
      await route.fulfill({ json: { submissions: data.submissions } });
    });
    await dialog
      .getByRole("button", { name: "Find stale pending submissions", exact: true })
      .click();
    await expect(status).toHaveText("1 pending submission older than 3 days found.");
    await expect(status.getByRole("checkbox")).toHaveCount(0);
    await expect(dialog.getByRole("checkbox")).toHaveCount(1);
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-stale-holds-found");
  });

  test("Scenario: 51-row pending review crosses a page without revisiting skipped records", async ({
    page,
  }) => {
    await adminLogin(page);
    const p = await newCollection(page);
    expect((await submitRequest(page, details(p.id))).status()).toBe(201);
    const original = (
      await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json()
    ).submissions[0];
    // UI contract fixture only: the store's real 51-row filtering/export case is
    // separate. No production seed endpoint or 51 public uploads are introduced.
    const rows = Array.from({ length: 51 }, (_, i) => ({
      ...original,
      id: randomUUID(),
      reference: `PAY-0000-${String(i + 1).padStart(4, "0")}`,
      identity: { ...original.identity, name: "Batch review" },
      audit: [],
    }));
    const fetched: number[] = [];
    await page.route("**/api/admin/payments?**", async (route) => {
      const url = new URL(route.request().url());
      if (
        url.searchParams.get("payableId") !== p.id ||
        url.searchParams.get("status") !== "pending"
      )
        return route.continue();
      expect(url.searchParams.get("query")).toBe("Batch");
      expect(url.searchParams.get("fulfilment")).toBe("not_released");
      const pageNumber = Number(url.searchParams.get("page") ?? 1);
      fetched.push(pageNumber);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          payables: [],
          submissions: rows.slice((pageNumber - 1) * 50, pageNumber * 50),
          total: 51,
        }),
      });
    });
    await page.goto(
      `/admin/payments/${p.id}?query=Batch&status=pending&fulfilment=not_released&page=1`,
    );
    const download = page.getByRole("link", { name: "Download CSV", exact: true });
    if (!(await download.isVisible())) {
      await page.getByRole("button", { name: "More actions", exact: true }).click();
    }
    const exportLink = new URL((await download.getAttribute("href"))!, ORIGIN);
    expect(exportLink.searchParams.get("query")).toBe("Batch");
    expect(exportLink.searchParams.get("status")).toBe("pending");
    expect(exportLink.searchParams.get("fulfilment")).toBe("not_released");
    if (await page.getByRole("menu").isVisible()) await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Review pending", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Review payment", exact: true });
    for (let i = 0; i < 51; i++) {
      await expect(dialog.locator(".pay-reference")).toHaveText(rows[i].reference);
      await dialog.getByRole("button", { name: "Next pending", exact: true }).click();
    }
    await expect(dialog.getByRole("status")).toContainText("No unvisited pending submissions");
    expect(fetched).toContain(2);
    expect(
      (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json()).submissions,
    ).toHaveLength(1);
  });

  test("Scenario: configured modes, methods and custom answers survive submission and changed notices refuse old forms", async ({
    page,
  }) => {
    await adminLogin(page);
    for (const [pricing, kind] of [
      ["fixed", "maya"],
      ["contribution", "bank"],
    ] as const) {
      const p = await newCollection(page, {
        pricing,
        priceCents: 12500,
        minimumCents: 5000,
        extraFields: [
          { id: "pickup", label: "Pickup", type: "select", required: true, options: ["Desk"] },
          { id: "confirm", label: "Confirmed", type: "checkbox", required: true, options: [] },
        ],
        methods: [
          {
            id: kind,
            kind,
            label: `Synthetic ${kind}`,
            accountName: "Synthetic council",
            accountNumber: "TEST-ONLY",
            instructions: "Test only",
            qrUrl: "",
          },
        ],
      });
      const input = {
        ...details(p.id),
        methodId: kind,
        lines: [{ variantId: "base", quantity: 1, unitCents: 6000 }],
        extras: { pickup: "Desk", confirm: true },
        paidCents: pricing === "fixed" ? 12500 : 6000,
      };
      const response = await submitRequest(page, input);
      expect(response.status(), await response.text()).toBe(201);
      expect((await response.json()).submission.totalCents).toBe(input.paidCents);
      const rows = (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json())
        .submissions;
      expect(rows[0]).toMatchObject({
        method: { kind },
        extras: { pickup: "Desk", confirm: true },
        privacyEvidence: { payableVersion: 1, action: "payer_consent" },
      });
      const changed = (
        await adminAction(page, {
          action: "save_payable",
          payable: { ...p, retentionNotice: "Updated synthetic notice" },
        })
      ).payable;
      expect(changed.version).toBe(2);
      const stale = await submitRequest(page, {
        ...input,
        identity: { ...input.identity, studentId: student() },
        transactionReference: `STALE-${randomUUID()}`,
      });
      expect(stale.status()).toBe(409);
      expect(await stale.text()).toContain("privacy notice changed");
      expect(
        (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json())
          .submissions,
      ).toHaveLength(1);
    }
    // Exercise a recoverable pre-write outage through the public form; do not
    // confuse this intercepted UI response with live database resilience proof.
    const p = await newCollection(page);
    await page.goto(`/pay/${p.slug}`);
    for (const [label, value] of [
      ["Student ID *", student()],
      ["Full name *", "Synthetic Recovery"],
      ["Program / course *", "BSIT"],
      ["Year level *", "3"],
      ["GCash reference no.", `RECOVER-${randomUUID()}`],
    ])
      await page.getByLabel(label, { exact: true }).fill(value);
    await page
      .getByLabel(/Screenshot of your receipt/)
      .setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: proof });
    await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();
    await page.route(
      "**/api/pay/submit",
      (route) =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "Synthetic pre-write outage" }),
        }),
      { times: 1 },
    );
    await page.getByRole("button", { name: "Submit payment", exact: true }).click();
    await expect(page.locator(".pay-error[role=alert]")).toContainText(
      "Synthetic pre-write outage",
    );
    await expect(page.getByLabel("Full name *", { exact: true })).toHaveValue("Synthetic Recovery");
    await expect(page.getByRole("button", { name: "Submit payment", exact: true })).toBeEnabled();
    // Pace against the unchanged IP budget before retrying a real write.
    const response = page.waitForResponse((r) => r.url().endsWith("/api/pay/submit"));
    await page.getByRole("button", { name: "Submit payment", exact: true }).click();
    const result = await response;
    if (result.status() === 429) {
      await expect(page.locator(".pay-error[role=alert]")).toContainText("Too many");
      await page.waitForTimeout(60000);
      await page.getByRole("button", { name: "Submit payment", exact: true }).click();
    }
    await expect(
      page.getByRole("heading", { name: "Save your council PAY code", exact: true }),
    ).toBeVisible();
  });

  test("Scenario: HTTP races, one pending per student, rejected-reference recovery and exact officer accounting", async ({
    page,
  }) => {
    await adminLogin(page);
    const stock = await newCollection(page, {
      variants: (await (await page.request.get("/api/admin/payments")).json()).payables
        .find((p: { id: string }) => p.id === shirtId)
        .variants.map((v: object) => ({ ...v, stock: 1 })),
    });
    const race = await Promise.all([
      submitRequest(page, {
        ...details(stock.id),
        lines: [{ variantId: "L-Polo", quantity: 1, unitCents: 1 }],
      }),
      submitRequest(page, {
        ...details(stock.id),
        lines: [{ variantId: "L-Polo", quantity: 1, unitCents: 1 }],
      }),
    ]);
    expect(race.map((r) => r.status()).sort()).toEqual([201, 400]);
    const refused = race.find((r) => r.status() === 400)!;
    expect(await refused.text()).toContain("stock");
    expect(
      (await (await page.request.get(`/api/admin/payments?payableId=${stock.id}`)).json())
        .submissions,
    ).toHaveLength(1);
    const p = await newCollection(page);
    const claim = details(p.id);
    expect((await submitRequest(page, claim)).status()).toBe(201);
    const duplicate = await submitRequest(page, {
      ...claim,
      transactionReference: `NEW-${randomUUID()}`,
    });
    expect(duplicate.status()).toBe(400);
    expect(await duplicate.text()).toContain("/pay/status");
    let rows = (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json())
      .submissions;
    expect(rows).toHaveLength(1);
    let s = rows[0];
    await adminAction(page, {
      action: "update",
      id: s.id,
      change: {
        version: s.version,
        action: "rejected",
        reason: "Reference entered by wrong payer",
      },
    });
    const replacement = await submitRequest(page, {
      ...claim,
      identity: { ...claim.identity, studentId: student() },
    });
    expect(replacement.status(), await replacement.text()).toBe(201);
    rows = (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json())
      .submissions;
    s = rows.find((s: { paymentStatus: string }) => s.paymentStatus === "pending");
    const verified = (
      await adminAction(page, {
        action: "update",
        id: s.id,
        change: { version: 1, action: "verified", historyChecked: true },
      })
    ).submission;
    expect(verified.audit.at(-1)).toMatchObject({
      action: "verified",
      actor: "e2e-admin@example.invalid",
    });
    const refund = (
      await adminAction(page, {
        action: "update",
        id: s.id,
        change: { version: 2, action: "refunded", reason: "Money returned outside the app" },
      })
    ).submission;
    expect(refund.paymentStatus).toBe("refunded");
    expect(refund.audit.at(-1).reason).toBe("Money returned outside the app");
    const terminal = await page.request.post("/api/admin/payments", {
      headers: { Origin: ORIGIN },
      data: {
        action: "update",
        id: s.id,
        change: { version: 3, action: "verified", historyChecked: true },
      },
    });
    expect(terminal.status()).toBe(400);
    const cash = (
      await adminAction(page, {
        action: "cash",
        payableId: p.id,
        details: { ...details(p.id), methodId: "cash", transactionReference: `0000${Date.now()}` },
      })
    ).submission;
    expect(cash).toMatchObject({
      paymentStatus: "verified",
      totalCents: 90000,
      method: { kind: "cash" },
    });
    expect(cash.audit).toHaveLength(1);
    expect(cash.audit[0]).toMatchObject({
      action: "cash_recorded",
      actor: "e2e-admin@example.invalid",
    });
    const listing = (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json())
      .submissions;
    expect(
      listing
        .filter((s: { paymentStatus: string }) => s.paymentStatus === "verified")
        .reduce((n: number, s: { totalCents: number }) => n + s.totalCents, 0),
    ).toBe(90000);
    const csv = await (
      await page.request.get(`/api/admin/payments?payableId=${p.id}&export=csv`)
    ).text();
    for (const value of [
      "Verified at UTC",
      "Verified by",
      "Reported / recorded amount PHP",
      "e2e-admin@example.invalid",
      "Money returned outside the app",
      "BSIT",
      cash.transactionReference,
    ])
      expect(csv).toContain(value);
    const cancel = (
      await adminAction(page, {
        action: "update",
        id: cash.id,
        change: { version: 1, action: "cancelled", reason: "Duplicate cash record corrected" },
      })
    ).submission;
    expect(cancel.paymentStatus).toBe("cancelled");
    const status = await page.request.post("/api/pay/status", {
      headers: { Origin: ORIGIN },
      data: { reference: s.reference, studentId: s.identity.studentId },
    });
    const projection = (await status.json()).submission;
    expect(projection.paymentStatus).toBe("Refunded");
    for (const key of ["proofPath", "transactionReference", "identity", "audit", "extras"])
      expect(projection).not.toHaveProperty(key);
    const staleRefusal = await page.request.post("/api/admin/payments", {
      headers: { Origin: ORIGIN },
      data: {
        action: "release_stale",
        payableId: p.id,
        days: 3,
        selected: [{ id: cash.id, version: 2 }],
        reason: "Officer supervised review",
      },
    });
    expect(staleRefusal.status()).toBe(400);
  });

  for (const outcome of ["pdf", "error", "decode-error", "image"] as const)
    test(`Scenario: proof ${outcome} outcome updates the persistent polite status`, async ({
      page,
    }) => {
      await adminLogin(page);
      const p = await newCollection(page);
      expect((await submitRequest(page, details(p.id))).status()).toBe(201);
      await page.goto(`/admin/payments/${p.id}`);
      const validImage = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        return canvas.toDataURL("image/png").split(",")[1];
      });
      let finish!: () => void;
      const ready = new Promise<void>((resolve) => {
        finish = resolve;
      });
      await page.route("**/api/admin/payments/proof?*", async (route) => {
        await ready;
        await route.fulfill(
          outcome === "pdf"
            ? { status: 200, contentType: "application/pdf", body: "%PDF-synthetic" }
            : outcome === "error"
              ? { status: 503, body: "Synthetic failure" }
              : {
                  status: 200,
                  contentType: "image/png",
                  body:
                    outcome === "image"
                      ? Buffer.from(validImage, "base64")
                      : Buffer.from("Undecodable synthetic PNG"),
                },
        );
      });
      await page.getByRole("button", { name: "Review pending", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Review payment", exact: true });
      const status = dialog.locator(".pay-proof-status");
      await expect(status).toHaveCount(1);
      await expect(status).toHaveAttribute("aria-live", "polite");
      await expect(status).toHaveAttribute("aria-atomic", "true");
      await expect(status).toHaveText("Loading proof…");
      finish();
      await expect(status).toHaveText(
        outcome === "pdf"
          ? "PDF proofs use the private download link."
          : outcome === "image"
            ? "Proof image loaded."
            : "Proof could not be loaded. Use the download link or retry.",
      );
      if (outcome === "image")
        expect(
          await dialog
            .locator(".pay-proof-preview")
            .evaluate((img) => (img as HTMLImageElement).naturalWidth),
        ).toBeGreaterThan(0);
      await expect(dialog.getByRole("link", { name: "Download private proof" })).toBeVisible();
      await expect(status.locator("img, a")).toHaveCount(0);
      await dialog.getByRole("button", { name: "Hide proof preview", exact: true }).click();
      await expect(status).toHaveText("");
      await expect(status).toHaveCount(1);
    });

  test("Scenario: pending queue skips forward, conflicts reload safely, and stale release is officer-selected", async ({
    page,
  }, testInfo) => {
    await adminLogin(page);
    const p = await newCollection(page);
    const refs: string[] = [];
    for (let i = 0; i < 3; i++) {
      const response = await submitRequest(page, details(p.id));
      expect(response.status()).toBe(201);
      refs.push((await response.json()).submission.reference);
    }
    await page.goto(`/admin/payments/${p.id}`);
    await page.getByRole("button", { name: "Review pending", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Review payment", exact: true });
    await expect(dialog).toContainText(refs[0]);
    await dialog.getByRole("button", { name: "Next pending", exact: true }).click();
    await expect(dialog).toContainText(refs[1]);
    await dialog.getByRole("button", { name: "Next pending", exact: true }).click();
    await expect(dialog).toContainText(refs[2]);
    await dialog.getByRole("button", { name: "Next pending", exact: true }).click();
    await expect(dialog.getByRole("status")).toContainText("No unvisited pending");
    await dialog.getByRole("button", { name: "Reject…", exact: true }).click();
    await expect(dialog.getByLabel(/^Reason \(at least 5 characters\)/)).toBeFocused();
    await dialog
      .getByLabel(/^Reason \(at least 5 characters\)/)
      .fill("Keep this draft after conflict");
    const data = (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json())
      .submissions;
    const current = data.find((s: { reference: string }) => s.reference === refs[2]);
    await adminAction(page, {
      action: "update",
      id: current.id,
      change: { version: 1, action: "verified", historyChecked: true },
    });
    await dialog.getByRole("button", { name: "Confirm rejection", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("changed");
    await expect(
      dialog.getByRole("button", { name: "Confirm rejection", exact: true }),
    ).toBeDisabled();
    await dialog.getByRole("button", { name: "Back", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Verify & next", exact: true })).toBeDisabled();
    await dialog.getByRole("button", { name: "More", exact: true }).click();
    await dialog.getByRole("menuitem", { name: "Reload submission", exact: true }).click();
    await expect(dialog.getByText("Verified", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "More", exact: true }).click();
    await dialog.getByRole("menuitem", { name: "Record refund…", exact: true }).click();
    await expect(dialog.getByLabel(/^Reason \(at least 5 characters\)/)).toHaveValue(
      "Keep this draft after conflict",
    );
    await dialog.getByRole("button", { name: "Back", exact: true }).click();
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-reloaded-review");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    await toolbarAction(page, "Release stale holds");
    const release = page.getByRole("dialog", { name: "Release stale holds", exact: true });
    await expect(release.getByLabel("Pending longer than (days)", { exact: true })).toHaveValue(
      "3",
    );
    await release
      .getByRole("button", { name: "Find stale pending submissions", exact: true })
      .click();
    await expect(release).toContainText("No pending submissions older than 3 days");
    await expect(
      release.getByRole("button", { name: "Reject selected and release stock", exact: true }),
    ).toBeDisabled();
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-stale-holds");
    await release.getByRole("button", { name: "Close", exact: true }).click();
    await expect(release).toBeHidden();
    await toolbarAction(page, "Inspect retained proofs");
    await expect(page.getByText("Private proof inventory", { exact: true })).toBeVisible();
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-proof-inventory");
  });

  test("Scenario: shirt payer, masked status, officer verification, fulfilment and manual cash", async ({
    page,
  }, testInfo) => {
    await page.goto("/pay/org-shirt");
    await expect(page.getByRole("heading", { name: "Org Shirt", exact: true })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex.*nofollow/,
    );
    if (testInfo.project.name === "chromium") await publicShots(page, "payable");
    const studentId = student(),
      txn = `TEST-${randomUUID()}`;
    const queueName = `Synthetic Queue ${studentId}`;
    await page.getByRole("combobox", { name: "Size", exact: true }).selectOption("L");
    await page.getByRole("combobox", { name: "Type", exact: true }).selectOption("Polo");
    await page.getByLabel("Quantity", { exact: true }).fill("2");
    await page.getByLabel("Student ID *", { exact: true }).fill(studentId);
    await page.getByLabel("Full name *", { exact: true }).fill(queueName);
    await page.getByLabel("Program / course *", { exact: true }).fill("BSIT");
    await page.getByLabel("Year level *", { exact: true }).fill("3");
    await expect(page.getByLabel(/^Section/)).toHaveCount(0);
    await page.getByLabel("GCash reference no.", { exact: true }).fill(txn);
    await page
      .getByLabel(/Screenshot of your receipt/)
      .setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: proof });
    await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();
    let submitCount = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/api/pay/submit")) submitCount++;
    });
    await page.getByLabel(/Screenshot of your receipt/).setInputFiles({
      name: "too-large.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
    });
    await page.getByRole("button", { name: "Submit payment" }).click();
    await expect(page.locator("#pay-proof-error")).toContainText("over 4 MB");
    expect(submitCount).toBe(0);
    await expect(page.locator("#pay-proof-error")).toBeFocused();
    await expect(page.getByLabel(/Screenshot of your receipt/)).toHaveAttribute(
      "aria-describedby",
      /pay-proof-error/,
    );
    // A real decodable PNG padded beyond 5 MiB exercises screenshot compression.
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 2400;
      canvas.height = 1200;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    const largePng = Buffer.concat([Buffer.from(png, "base64"), Buffer.alloc(5 * 1024 * 1024)]);
    await page.getByLabel(/Screenshot of your receipt/).setInputFiles({
      name: "large-screenshot.png",
      mimeType: "image/png",
      buffer: largePng,
    });
    await expect(page.locator("#pay-proof-error")).toHaveCount(0);
    await expect(page.locator("#pay-paid-display")).toHaveText("₱900.00");
    await expect(page.locator('input[type="hidden"][name="paid"]')).toHaveValue("900.00");
    const result = page.waitForResponse(
      (r) => r.url().endsWith("/api/pay/submit") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Submit payment" }).click();
    const rateRejected = (await result).status() === 429;
    if (rateRejected) {
      // A shared sandbox budget can reject before writing; wait before one explicit retry.
      await page.waitForTimeout(60_000);
      await page.getByRole("button", { name: "Submit payment" }).click();
    }
    await expect(page.getByText("Pending verification", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Save your council PAY code" })).toBeFocused();
    const reference = await page.getByLabel("Reference code", { exact: true }).innerText();
    expect(submitCount).toBe(rateRejected ? 2 : 1);
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error("denied");
          },
        },
      }),
    );
    await page.getByRole("button", { name: "Copy reference code", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Payment submission" }).locator("p[role=status]"),
    ).toContainText("Select and copy");
    expect(reference).toMatch(/^PAY-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    if (testInfo.project.name === "chromium") await publicShots(page, "confirmation");
    await page.goto("/pay/status");
    if (testInfo.project.name === "chromium") await publicShots(page, "status");
    await page
      .getByLabel("Council reference code", { exact: true })
      .fill(reference.toLowerCase().replaceAll("-", ""));
    await page.getByLabel("Student ID", { exact: true }).fill(studentId);
    await page.getByRole("button", { name: "Check status", exact: true }).click();
    const status = page.getByRole("region", { name: "Payment status" });
    await expect(status.getByRole("heading")).toHaveText("Waiting for an officer to check");
    await expect(status).toContainText("₱900.00");
    await expect(status).toContainText("S***");
    await expect(status.getByRole("heading")).toBeFocused();
    await expect(status).toContainText("privacy@example.invalid");
    await expect(status).not.toContainText(studentId);
    await expect(status).not.toContainText(queueName);
    if (testInfo.project.name === "chromium") await publicShots(page, "status-result");
    const lookup = (ref: string, id: string) =>
      page.request.post("/api/pay/status", {
        headers: { Origin: ORIGIN },
        data: { reference: ref, studentId: id },
      });
    const wrong = await lookup(reference, "WRONG"),
      missing = await lookup(`PAY-0000-0000`, studentId);
    expect(wrong.status()).toBe(404);
    expect(await wrong.json()).toEqual(await missing.json());
    await page.getByLabel("Student ID", { exact: true }).fill("WRONG");
    await page.getByRole("button", { name: "Check status", exact: true }).click();
    await expect(status).toHaveCount(0);
    await expect(page.locator(".pay-error[role=alert]")).toContainText(
      "Check the PAY code and student ID",
    );
    const nextDetails = details(shirtId);
    // Keep the queue scoped to this scenario across viewport projects sharing the sandbox.
    nextDetails.identity.name = queueName;
    const second = await submitRequest(page, nextDetails);
    expect(second.status()).toBe(201);
    const nextReference = (await second.json()).submission.reference;
    await adminLogin(page);
    await page.goto("/admin/payments");
    await expect(page.locator("h1")).toHaveText("Payments");
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-list");
    if (testInfo.project.name === "chromium") {
      await page.goto("/admin/finances");
      await expect(page.locator("h1")).toHaveText("Finances");
      await adminShots(page, "admin-finances-comparison");
    }
    await page.goto(`/admin/payments/${shirtId}`);
    await expect(page.locator(".adm-key-figures")).toContainText("Pending");
    await expect(page.locator(".adm-key-figures")).toContainText("Awaiting claim");
    await expect(page.locator(".adm-key-figures")).toContainText("Claimed");
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await page.getByRole("radio", { name: "Pending verification", exact: true }).check();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: /Remove filter Pending verification/ }).click();
    await page.getByRole("searchbox", { name: "Search submissions", exact: true }).fill(queueName);
    await expect(
      page
        .getByRole("button", { name: `Review ${nextReference}`, exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-submissions");
    await page
      .getByRole("button", { name: `Review ${reference}`, exact: true })
      .filter({ visible: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Review payment", exact: true });
    await expect(dialog).toContainText(studentId);
    const proofUrl = await dialog
      .getByRole("link", { name: "Download private proof" })
      .getAttribute("href");
    const savedProof = await page.request.get(proofUrl!);
    expect(savedProof.status()).toBe(200);
    expect(savedProof.headers()["content-type"]).toBe("image/webp");
    expect(savedProof.headers()["content-disposition"]).toBe(
      'attachment; filename="payment-proof.webp"',
    );
    const savedBytes = await savedProof.body();
    expect(savedBytes.length).toBeLessThan(4 * 1024 * 1024);
    expect(savedBytes.toString("ascii", 0, 4)).toBe("RIFF");
    expect(savedBytes.toString("ascii", 8, 12)).toBe("WEBP");
    const image = dialog.getByRole("img", { name: /Submitted payment proof/ });
    await expect(image).toBeVisible();
    await expect(image).toHaveJSProperty("naturalWidth", 2048);
    await expect(image).toHaveJSProperty("naturalHeight", 1024);
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-review");
    await dialog
      .getByRole("checkbox", { name: "I found this payment in the GCash / bank history" })
      .check();
    await dialog.getByRole("button", { name: "Verify payment", exact: true }).click();
    await expect(dialog.getByText("Verified", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("status")).toContainText("Submission updated: Verified.");
    await expect(dialog.getByRole("status")).toBeFocused();
    await expect(dialog).toContainText("e2e-admin@example.invalid");
    await dialog.getByRole("button", { name: "Mark ready to claim", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Mark claimed", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Mark claimed", exact: true }).click();
    await expect(dialog).toContainText("Claimed");
    await dialog.getByRole("button", { name: "Next pending", exact: true }).click();
    await expect(dialog).toContainText(nextReference);
    await expect(dialog.getByRole("status")).toBeFocused();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("searchbox", { name: "Search submissions", exact: true }).fill(reference);
    await expect(
      page
        .getByRole("button", { name: `Review ${nextReference}`, exact: true })
        .filter({ visible: true }),
    ).toHaveCount(0);
    const adminData = await (
      await page.request.get(`/api/admin/payments?payableId=${shirtId}`)
    ).json();
    const order = adminData.submissions.find(
      (s: { reference: string }) => s.reference === reference,
    );
    expect(order.totalCents).toBe(90000);
    expect(order.fulfilmentStatus).toBe("claimed");
    expect(order.audit.map((e: { action: string }) => e.action)).toEqual([
      "submitted",
      "verified",
      "ready",
      "claimed",
    ]);
    expect(
      order.audit
        .slice(1)
        .every(
          (e: { actor: string; at: string }) =>
            e.actor === "e2e-admin@example.invalid" && Number.isFinite(Date.parse(e.at)),
        ),
    ).toBe(true);
    expect((await (await lookup(reference, studentId)).json()).submission.fulfilmentStatus).toBe(
      "Claimed",
    );
    expect(
      adminData.submissions
        .filter((s: { paymentStatus: string }) => s.paymentStatus === "verified")
        .reduce((n: number, s: { totalCents: number }) => n + s.totalCents, 0),
    ).toBeGreaterThanOrEqual(90000);
    await page.getByRole("button", { name: "Record cash", exact: true }).click();
    const cash = page.getByRole("dialog", { name: "Record cash payment", exact: true });
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-cash");
    await cash.getByLabel("Student ID *", { exact: true }).fill(student());
    await cash.getByLabel("Full name *", { exact: true }).fill("Synthetic Cash Payer");
    await cash.getByLabel("Program / course *", { exact: true }).fill("BSIT");
    await cash.getByLabel("Year level *", { exact: true }).fill("3");
    await cash.getByLabel("OR / receipt number", { exact: true }).fill(`OR-${randomUUID()}`);
    await cash.getByRole("checkbox", { name: /The payer has read/ }).check();
    await cash.getByRole("button", { name: "Record cash payment", exact: true }).click();
    await expect(cash).toBeHidden();
    await expect(
      page.getByRole("status").filter({ hasText: "Cash payment recorded as Verified" }),
    ).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "Cash payment recorded as Verified" }),
    ).toContainText(/PAY-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}/);
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-cash-success");
    const csv = await page.request.get(`/api/admin/payments?payableId=${shirtId}&export=csv`);
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain(reference);
    const download = page.getByRole("link", { name: "Download CSV", exact: true });
    if (!(await download.isVisible())) {
      await page.getByRole("button", { name: "More actions", exact: true }).click();
    }
    const csvUrl = await download.getAttribute("href");
    const filteredCsv = await (await page.request.get(csvUrl!)).text();
    expect(filteredCsv).toContain(reference);
    expect(filteredCsv).not.toContain("Synthetic Cash Payer");
  });

  test("Scenario: tampered prices, unknown variants and invalid uploads", async ({ page }) => {
    const input = details(shirtId),
      accepted = await submitRequest(page, input);
    expect(accepted.status(), await accepted.text()).toBe(201);
    expect((await accepted.json()).submission.totalCents).toBe(90000);
    const unknown = await submitRequest(page, {
      ...details(shirtId),
      lines: [{ variantId: "unknown", quantity: 1, unitCents: 1 }],
    });
    expect(unknown.status()).toBe(400);
    expect(await unknown.text()).toContain("Unknown variant");
    const invalid = await submitRequest(
      page,
      details(shirtId),
      "text/html",
      Buffer.from("<script>bad</script>"),
    );
    expect(invalid.status()).toBe(400);
    const mismatch = await submitRequest(
      page,
      details(shirtId),
      "image/png",
      Buffer.from("not a PNG"),
    );
    expect(mismatch.status()).toBe(400);
    const oversized = await submitRequest(
      page,
      details(shirtId),
      "image/png",
      Buffer.alloc(4 * 1024 * 1024 + 1),
    );
    expect(oversized.status()).toBe(400);
    const unauthorized = await page.request.get("/api/admin/payments");
    expect(unauthorized.status()).toBe(401);
    for (const action of ["update", "cash", "save_payable", "release_stale", "proof_inventory"])
      expect(
        (
          await page.request.post("/api/admin/payments", {
            headers: { Origin: ORIGIN },
            data: { action },
          })
        ).status(),
      ).toBe(401);
    expect((await page.request.get(`/api/admin/payments/proof?id=${shirtId}`)).status()).toBe(401);
    // An exact double-submit must never create a second payment or reserve more stock.
    const replay = await submitRequest(page, input);
    expect(replay.status()).toBe(400);
    expect(await replay.text()).toContain("/pay/status");
    const csrf = await page.request.post("/api/pay/status", {
      headers: { Origin: "https://evil.invalid" },
      data: { reference: "x", studentId: "x" },
    });
    expect(csrf.status()).toBe(403);
  });

  test("Scenario: closed, out-of-stock and draft payables are refused and hidden", async ({
    page,
  }, testInfo) => {
    await adminLogin(page);
    const all = await (await page.request.get("/api/admin/payments")).json();
    const base = all.payables.find((p: { id: string }) => p.id === shirtId);
    const suffix = randomUUID().slice(0, 8);
    const closed = (
      await adminAction(page, {
        action: "save_payable",
        payable: {
          ...base,
          id: "",
          version: 0,
          slug: `closed-${suffix}`,
          title: "Closed test collection",
          closesAt: "2020-01-01T00:00:00Z",
        },
      })
    ).payable;
    const empty = (
      await adminAction(page, {
        action: "save_payable",
        payable: {
          ...base,
          id: "",
          version: 0,
          slug: `empty-${suffix}`,
          title: "Stock test collection",
          variants: base.variants.map((v: object) => ({ ...v, stock: 0 })),
        },
      })
    ).payable;
    for (const p of [closed, empty]) {
      const r = await submitRequest(page, details(p.id));
      expect(r.status()).toBe(400);
      expect(await r.text()).toContain(p.id === empty.id ? "stock" : "not open");
      const data = await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json();
      expect(data.submissions).toHaveLength(0);
    }
    await page.goto(`/pay/${closed.slug}`);
    await expect(page.getByRole("heading", { name: "Submissions are closed" })).toBeVisible();
    await expect(page.getByText(/For payment questions or corrections/)).toContainText(
      "privacy@example.invalid",
    );
    if (testInfo.project.name === "chromium") await publicShots(page, "closed");
    const draft = await page.goto("/pay/draft-payable");
    expect(draft?.status()).toBe(404);
    await page.goto("/pay");
    await expect(page.getByRole("link", { name: "Draft payable" })).toHaveCount(0);
    for (const patch of [{ status: "archived" }, { opensAt: "2099-01-01T00:00:00Z" }]) {
      const p = await newCollection(page, patch);
      await page.goto("/pay");
      await expect(page.locator(`a[href="/pay/${p.slug}"]`)).toHaveCount(0);
      const detail = await page.goto(`/pay/${p.slug}`);
      if (p.status === "archived") expect(detail?.status()).toBe(404);
      else {
        await expect(
          page.getByRole("heading", { name: "Submissions are not open yet", exact: true }),
        ).toBeVisible();
        await expect(page.locator(".pay-status-chip")).toHaveText("Opens Jan 1, 2099, 8:00 AM PHT");
      }
      const r = await submitRequest(page, details(p.id));
      expect([400, 404]).toContain(r.status());
      expect(
        (await (await page.request.get(`/api/admin/payments?payableId=${p.id}`)).json())
          .submissions,
      ).toHaveLength(0);
    }
    expect((await page.goto(`/pay/missing-${randomUUID()}`))?.status()).toBe(404);
  });

  test("Scenario: public Student services entry and configurable payable editor", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    await expect(
      page
        .getByRole("region", { name: "Student services" })
        .getByRole("link", { name: "Payment", exact: true }),
    ).toHaveAttribute("href", "/pay");
    await expect(
      page
        .getByRole("region", { name: "Student services" })
        .getByRole("link", { name: "Check a payment" }),
    ).toHaveAttribute("href", "/pay/status");
    const sitemap = await page.request.get("/sitemap.xml");
    expect(await sitemap.text()).not.toMatch(/\/pay(?:<|\/)/);
    await page.goto("/pay");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex.*nofollow/,
    );
    if (testInfo.project.name === "chromium") await publicShots(page, "pay-list");
    await page.goto("/pay/council-contribution");
    await expect(page.locator("output#pay-contribution")).toHaveText("₱50.00");
    await expect(page.locator("input#pay-contribution")).toHaveCount(0);
    await expect(page.locator('input[name="paid"]:not([type="hidden"])')).toHaveCount(0);
    await expect(page.locator("#pay-paid-display")).toHaveText("₱50.00");
    for (const [label, value] of [
      ["Student ID *", student()],
      ["Full name *", "Synthetic Contribution"],
      ["Program / course *", "BSIT"],
      ["Year level *", "3"],
      ["GCash reference no.", "SYNTHETIC"],
    ])
      await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel(/Screenshot of your receipt/).setInputFiles({
      name: "proof.png",
      mimeType: "image/png",
      buffer: proof,
    });
    await page.getByRole("checkbox", { name: "I agree to the privacy notice above." }).check();
    await expect(page.locator("#pay-quantity")).toHaveCount(0);
    await expect(page.locator("#pay-paid-display")).toHaveText("₱50.00");
    await expect(page.locator('input[type="hidden"][name="paid"]')).toHaveValue("50.00");
    if (testInfo.project.name === "chromium") await publicShots(page, "contribution");
    await adminLogin(page);
    await page.goto("/admin/payments/new");
    await expect(page.locator("h1")).toHaveText("New payable");
    await expect(page.getByText("New payable", { exact: true })).toHaveCount(1);
    await expect(page.getByText("Upload public cover image", { exact: true })).toBeVisible();
    await expect(page.locator(".pay-editor-upload--cover")).toContainText(
      "Cover images upload to public storage immediately, even while the payable is a draft.",
    );
    await expect(page.locator(".pay-editor-save")).toContainText("Unsaved draft");
    await expect(
      page.locator(".pay-editor").getByText("/pay/", { exact: true }).first(),
    ).toBeVisible();
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-new");
    const title = `Test membership ${randomUUID().slice(0, 6)}`;
    await page.getByLabel(/^Title/).fill(title);
    await page.getByLabel(/^Payment web address/).fill(title.toLowerCase().replaceAll(" ", "-"));
    await page.getByLabel("Pricing mode", { exact: true }).selectOption("variants");
    for (const [index, name, values] of [
      [1, "Size", "S, L"],
      [2, "Type", "Polo, Round"],
    ] as const) {
      await page.getByRole("button", { name: "Add option group", exact: true }).click();
      await page.getByLabel(`Group ${index} name`, { exact: true }).fill(name);
      await page.getByLabel(`Group ${index} values`, { exact: true }).fill(values);
    }
    const defaultPrice = page.getByLabel(/^Default price for newly built variants/);
    const build = page.getByRole("button", { name: "Build variants", exact: true });
    await defaultPrice.fill("0");
    await build.click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Enter a default price above ₱0" }),
    ).toBeVisible();
    await expect(page.getByLabel(/^L \/ Polo price \(PHP\)/)).toHaveCount(0);
    await defaultPrice.fill("125");
    await build.click();
    await expect(page.getByLabel(/^L \/ Polo price \(PHP\)/)).toBeVisible();
    await expect(page.getByLabel(/^L \/ Polo price \(PHP\)/)).toHaveValue("125.00");
    await page.getByLabel(/^L \/ Polo price \(PHP\)/).fill("450");
    await page.getByLabel("L / Polo stock", { exact: true }).fill("8");
    await page.getByRole("button", { name: "Build variants", exact: true }).click();
    await expect(page.getByLabel(/^L \/ Polo price \(PHP\)/)).toHaveValue("450.00");
    await expect(page.getByLabel("L / Polo stock", { exact: true })).toHaveValue("8");
    const identity = page.getByRole("table", { name: "Payer identity fields", exact: true });
    for (const label of [
      "Collect Student ID",
      "Required: Student ID",
      "Collect Full name",
      "Required: Full name",
    ]) {
      await expect(identity.getByRole("checkbox", { name: label, exact: true })).toBeChecked();
      await expect(identity.getByRole("checkbox", { name: label, exact: true })).toBeDisabled();
    }
    for (const field of ["Program / course", "Year level"]) {
      const collect = identity.getByRole("checkbox", { name: "Collect " + field, exact: true });
      const required = identity.getByRole("checkbox", { name: "Required: " + field, exact: true });
      await expect(collect).not.toBeChecked();
      await expect(collect).toBeEnabled();
      await expect(required).not.toBeChecked();
      await expect(required).toBeDisabled();
    }
    await expect(
      identity.getByRole("checkbox", { name: "Collect Section", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByLabel("Status", { exact: true }).locator("option:checked")).toHaveText(
      "Draft",
    );
    await expect(
      page.getByLabel("Method type", { exact: true }).locator("option:checked"),
    ).toHaveText("Cash");
    await expect(page.locator(".pay-editor-save")).toContainText("Draft · Hidden from students");
    await page.getByRole("button", { name: "Add custom field", exact: true }).click();
    await page.getByLabel(/^Field label/).fill("Preferred pickup");
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.locator("h1")).toHaveText(title);
    expect(new URL(page.url()).pathname).toMatch(/\/admin\/payments\/[0-9a-f-]{36}$/);
    await toolbarAction(page, "Edit payable", "link");
    await expect(page.locator("h1")).toHaveText("Edit payable");
    await expect(page.locator(".pay-editor-save")).toContainText("All saved");
    if (testInfo.project.name === "chromium") await adminShots(page, "admin-edit");
    await page.getByLabel("Pricing mode", { exact: true }).selectOption("fixed");
    await page.getByLabel("Status", { exact: true }).selectOption("open");
    await expect(page.locator(".pay-editor-save")).toContainText("Draft → Open on save");
    await expect(page.locator(".pay-editor-save")).toContainText("Unsaved changes");
    await page
      .getByLabel(/^Council privacy contact/)
      .fill("Synthetic council contact: privacy@example.invalid");
    await page
      .getByLabel(/^Retention and rights notice/)
      .fill("Synthetic records retained for this test server only.");
    await page
      .getByLabel(/^Approved basis and assistance route/)
      .fill("Synthetic optional membership test; ask the test desk for assistance and withdrawal.");
    await page
      .getByLabel(/^Recipients and service providers/)
      .fill("Synthetic local test officers only.");
    await page
      .getByLabel(/^Full privacy notice URL/)
      .fill("https://example.invalid/privacy-test-only");
    await page.getByRole("checkbox", { name: /^The responsible institution approved/ }).check();
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.locator("h1")).toHaveText(title);
    await expect(
      page.locator(".pay-detail-heading").getByText("Open", { exact: true }),
    ).toBeVisible();
    const data = await (await page.request.get("/api/admin/payments")).json();
    const p = data.payables.find((p: { title: string }) => p.title === title);
    expect(p.version).toBe(2);
    expect(p.extraFields[0].label).toBe("Preferred pickup");
    expect(p.identityFields).toEqual([
      { key: "studentId", required: true },
      { key: "name", required: true },
    ]);
    await page.goto(`/pay/${p.slug}`);
    await expect(
      page.getByRole("heading", { name: "Pay at the council office", exact: true }),
    ).toBeVisible();
  });

  test("Scenario: tight mobile editor shows complete variant prices in light and dark themes", async ({
    page,
  }) => {
    await adminLogin(page);
    await page.goto("/admin/payments/" + shirtId + "/edit");
    const footer = page.locator(".pay-editor-save");
    const save = footer.getByRole("button", { name: "Save changes", exact: true });
    await expect(footer.getByText("Open to students", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Status", { exact: true }).locator("option:checked")).toHaveText(
      "Open",
    );
    await expect(footer).toContainText("All saved");
    await expect(save).toHaveClass(/admin-kit-button--primary/);
    await expect(save).toBeDisabled();
    const sections = page.getByRole("navigation", { name: "Payable form sections" });
    await expect(sections.getByRole("link")).toHaveText([
      "Details",
      "Pricing",
      "Payer identity",
      "Custom fields",
      "Payment methods",
      "Privacy",
      "Clearance",
    ]);
    const variants = page.getByRole("table", { name: "Variants", exact: true });
    const identity = page.getByRole("table", { name: "Payer identity fields", exact: true });
    const polo = variants.getByRole("spinbutton", { name: /^S \/ Polo price \(PHP\)/ });
    const stock = variants.getByRole("spinbutton", { name: "S / Polo stock", exact: true });
    const round = variants.getByRole("spinbutton", { name: /^S \/ Round price \(PHP\)/ });
    const changed = variants.getByRole("spinbutton", { name: /^M \/ Polo price \(PHP\)/ });
    await changed.fill("100");
    await changed.blur();
    await expect(footer).toContainText("Unsaved changes");
    await expect(save).toHaveClass(/admin-kit-button--primary/);
    const collect = identity.getByRole("checkbox", {
      name: "Collect Program / course",
      exact: true,
    });
    await collect.uncheck();
    const approval = page.getByRole("checkbox", { name: /^The responsible institution approved/ });
    for (const width of [320, 393, 640, 641, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const theme of ["light", "dark"]) {
        await page
          .locator("html")
          .evaluate((el, value) => el.setAttribute("data-theme", value), theme);
        await expect(polo).toHaveValue("450.00");
        await expect(round).toHaveValue("300.00");
        await expect(changed).toHaveValue("100.00");
        if (width <= 767) {
          const navBox = (await sections.boundingBox())!;
          for (const link of await sections.getByRole("link").all()) {
            if (width === 641) {
              await link.evaluate((element) =>
                element.scrollIntoView({
                  block: "nearest",
                  inline: "nearest",
                  behavior: "instant",
                }),
              );
            }
            const box = (await link.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(navBox.x);
            expect(box.x + box.width).toBeLessThanOrEqual(navBox.x + navBox.width);
            expect(box.height).toBeGreaterThanOrEqual(44);
          }
        }
        for (const input of [polo, round, changed]) {
          const widthFits = await input.evaluate((amount: HTMLInputElement) => {
            const style = getComputedStyle(amount);
            const context = document.createElement("canvas").getContext("2d")!;
            context.font = style.font;
            const used = context.measureText(amount.value).width;
            const available =
              amount.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            return available >= used + 2;
          });
          expect(widthFits).toBe(true);
        }
        for (const table of [variants, identity]) {
          const inset = await table
            .locator("caption")
            .evaluate((caption) => parseFloat(getComputedStyle(caption).paddingInlineStart));
          expect(inset).toBeGreaterThanOrEqual(8);
        }
        for (const badge of await identity.getByText("Always required", { exact: true }).all()) {
          await expect(badge).toBeVisible();
        }
        await expect(identity.getByText("Always required", { exact: true })).toHaveCount(2);
        expect(
          await approval.evaluate((input) => {
            const labelText = input.nextElementSibling!;
            return labelText.getBoundingClientRect().left - input.getBoundingClientRect().right;
          }),
        ).toBeGreaterThanOrEqual(12);
        const collectTarget = collect.locator("..");
        expect((await collectTarget.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        if (width <= 640) {
          const spacing = await collect.evaluate((input) => {
            const cell = input.closest("td")!;
            const style = getComputedStyle(cell);
            const labelWidth = parseFloat(style.gridTemplateColumns);
            return (
              input.getBoundingClientRect().left -
              cell.getBoundingClientRect().left -
              parseFloat(style.paddingLeft) -
              labelWidth
            );
          });
          expect(spacing).toBeGreaterThanOrEqual(0);
          expect(spacing).toBeLessThanOrEqual(8);
          const priceBox = (await polo.locator("xpath=ancestor::td").boundingBox())!;
          const stockBox = (await stock.locator("xpath=ancestor::td").boundingBox())!;
          if (width === 640) {
            expect(stockBox.y).toBeCloseTo(priceBox.y, 0);
            expect(stockBox.width).toBeCloseTo(priceBox.width, 0);
          } else {
            expect(stockBox.y).toBeGreaterThan(priceBox.y);
          }
        } else {
          for (const label of ["Collect", "Required"]) {
            await expect(identity.getByText(label, { exact: true }).last()).toBeVisible();
          }
          const priceFrame = polo.locator(
            "xpath=ancestor::div[contains(@class, 'admin-kit-field__money')]",
          );
          expect((await stock.boundingBox())!.y).toBeCloseTo(
            (await priceFrame.boundingBox())!.y,
            0,
          );
        }
        const contrasts = await collect.evaluateAll(controlBorderContrasts);
        expect(contrasts).toHaveLength(2);
        expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(3);
        await expect
          .poll(
            () =>
              page.locator(".pay-editor-title").evaluate((title) => {
                window.scrollTo({ top: 0, behavior: "instant" });
                const topbar = document.querySelector(".admin-topbar")!;
                return title.getBoundingClientRect().top - topbar.getBoundingClientRect().bottom;
              }),
            { message: `Payable title clears the topbar at ${width}px in ${theme} mode` },
          )
          .toBeGreaterThanOrEqual(0);
        await expect(page.locator(".pay-editor-header")).toHaveCSS(
          "position",
          width <= 393 ? "static" : "sticky",
        );
        if (width <= 393) {
          await expect(footer).toHaveCSS("position", "sticky");
          await expect(
            page.getByRole("navigation", { name: "Admin mobile navigation" }),
          ).toBeHidden();
          const warning = page.locator(".pay-editor-upload--cover .pay-upload-warning");
          for (const control of [warning, polo]) {
            await control.evaluate((element) =>
              element.scrollIntoView({ block: "center", behavior: "instant" }),
            );
            await expect(control).toBeInViewport({ ratio: 1 });
            const box = (await control.boundingBox())!;
            expect(box.y + box.height).toBeLessThan((await footer.boundingBox())!.y);
          }
        }
        await save.scrollIntoViewIfNeeded();
        const saveIsReachable = await page
          .getByRole("button", { name: "Save changes", exact: true })
          .evaluate((button) => {
            const { left, top, width, height } = button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
          });
        expect(saveIsReachable).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(
          0,
        );
      }
    }
  });

  test("Scenario: payable editors keep all section labels and Title reachable at compact widths", async ({
    page,
  }, info) => {
    test.skip(info.project.name !== "chromium", "Uses explicit Chromium viewport and CSS zoom");
    await adminLogin(page);
    const observerErrors: string[] = [];
    page.on("pageerror", (error) => {
      if (error.message.includes("IntersectionObserver")) observerErrors.push(error.message);
    });
    for (const route of ["/admin/payments/new", `/admin/payments/${shirtId}/edit`]) {
      for (const [width, zoom] of [
        [393, 2],
        [640, 1],
        [641, 1],
      ]) {
        await page.setViewportSize({ width, height: 852 });
        await page.goto(route);
        const title = page.getByRole("textbox", { name: /^Title/ });
        await expect(title).toBeVisible();
        await page.locator("html").evaluate((root, scale) => {
          root.style.zoom = String(scale);
          window.scrollTo({ top: 0, behavior: "instant" });
        }, zoom);
        const sections = page.getByRole("navigation", { name: "Payable form sections" });
        const sectionLabelsAreReachable = () =>
          sections.getByRole("link").evaluateAll(
            (links, canScroll) =>
              links.every((link) => {
                if (canScroll) {
                  link.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
                }
                const range = document.createRange();
                range.selectNodeContents(link);
                const boxes = Array.from(range.getClientRects());
                return (
                  boxes.length > 0 &&
                  boxes.every(({ left, top, right, bottom }) =>
                    [left + 1, right - 1].every((x) =>
                      link.contains(document.elementFromPoint(x, (top + bottom) / 2)),
                    ),
                  )
                );
              }),
            zoom === 1 && width === 641,
          );
        if (zoom === 2) {
          const picker = sections.locator("details");
          const summary = picker.locator("summary");
          await expect(summary).toHaveText(/^Sections \(Details\)/);
          await expect(picker).not.toHaveAttribute("open", "");
          await expect(title).toBeInViewport({ ratio: 1 });
          expect(
            await title.evaluate((input) => {
              const box = input.getBoundingClientRect();
              return (
                document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === input
              );
            }),
          ).toBe(true);
          await summary.click();
          await expect(sections.getByRole("link")).toHaveCount(7);
          await expect.poll(sectionLabelsAreReachable).toBe(true);
          await page.keyboard.press("Escape");
          await expect(picker).not.toHaveAttribute("open", "");
          await expect(summary).toBeFocused();
          await expect(page.locator(".pay-editor-save")).toHaveCSS("position", "static");
        } else {
          await expect(sections.getByRole("link")).toHaveCount(7);
          await expect.poll(sectionLabelsAreReachable).toBe(true);
          const payerIdentity = sections.getByRole("link", { name: "Payer identity", exact: true });
          await payerIdentity.click();
          await expect(page).toHaveURL(/#pay-identity$/);
          const heading = page.locator("#pay-identity h2");
          await expect(heading).toBeInViewport({ ratio: 1 });
          expect(
            await heading.evaluate((element) => {
              const header = document.querySelector(".pay-editor-header")!;
              return element.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
            }),
          ).toBeGreaterThanOrEqual(20);
          await expect(payerIdentity).toHaveAttribute("aria-current", "location");
          await sections.getByRole("link", { name: "Pricing", exact: true }).click();
          await expect.poll(sectionLabelsAreReachable).toBe(true);
          await sections.getByRole("link", { name: "Privacy", exact: true }).click();
          await page.getByRole("textbox", { name: "Full privacy notice URL" }).focus();
          await page.keyboard.press("Tab");
          const contact = page.getByRole("textbox", { name: "Council privacy contact" });
          await expect(contact).toBeFocused();
          await expect(contact).toBeInViewport({ ratio: 1 });
        }
      }
    }
    expect(observerErrors).toEqual([]);
  });

  test("Scenario: authenticated officers recover from an empty collection and missing receipt", async ({
    page,
  }) => {
    await adminLogin(page);
    const payable = await newCollection(page);
    await page.goto("/admin/payments/" + payable.id);
    const reviewPending = page.getByRole("button", { name: "Review pending", exact: true });
    await expect(reviewPending).toBeDisabled();
    await expect(reviewPending).toHaveAccessibleDescription("0 pending");
    await expect(page.getByText("No submissions yet", { exact: true })).toBeVisible();
    await expect(page.getByText("Page 1 of 1", { exact: true })).toHaveCount(0);
    await page
      .getByRole("searchbox", { name: "Search submissions", exact: true })
      .fill("unmatched");
    await expect(page.getByText("No matching submissions", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Program & year report", exact: true }).click();
    await expect(page.getByText("Verified students", { exact: true })).toBeVisible();
    await expect(page.getByText("Pending students", { exact: true })).toBeVisible();
    const response = await page.goto("/admin/payments/receipts/" + randomUUID());
    // The admin loading boundary can flush before Next.js handles notFound().
    expect([200, 404]).toContain(response?.status());
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Receipt not found");
    const recovery = page.getByRole("region", { name: "Receipt not found", exact: true });
    await expect(recovery).toBeVisible();
    const back = recovery.getByRole("link", { name: "Back to Payments", exact: true });
    const dashboard = recovery.getByRole("link", { name: "Go to dashboard", exact: true });
    await expect(back).toHaveAttribute("href", "/admin/payments");
    await expect(dashboard).toHaveAttribute("href", "/admin");
    await expect(dashboard).toHaveClass(/admin-kit-button--secondary/);
    expect((await dashboard.boundingBox())?.y).toBe((await back.boundingBox())?.y);
  });
});
