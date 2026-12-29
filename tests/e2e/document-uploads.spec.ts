import { mkdir } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { testTempPath } from "../fixtures/temporary-directory";
import { adminLogin } from "./helpers/admin-login.mjs";
import { collectReactWarnings, type ReactWarningGuard } from "./helpers/react-warnings.mjs";

// Distinct seeded Completed published projects with linked records for CI attempts 0..2
// (playwright.config.ts bounds CI retries to 2; NewProjectDialog only creates unpublished drafts).
const publishedProjects = [
  "/projects/project-basa",
  "/projects/learning-access-toolkit",
  "/projects/student-accessibility-wayfinding",
] as const;
const screenshotDirectory = testTempPath("fte-docs-shots");
const pdfData = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");
const correctionReason = "Correct the published attachment.";
let reactWarnings: ReactWarningGuard;
const pdf = (name: string, buffer = pdfData) => ({ name, mimeType: "application/pdf", buffer });
const surface = (page: Page) => page.getByRole("region", { name: "Documents", exact: true });
const row = (docs: Locator, name: string) => docs.getByRole("listitem").filter({ hasText: name });
const visibility = (document: Locator) =>
  document.getByRole("switch", { name: /^Show .+ on public site$/ });

type Rect = { x: number; y: number; width: number; height: number; centerY: number };

function publishedProjectForAttempt(retry: number) {
  const selected = Number.isInteger(retry) ? publishedProjects[retry] : undefined;
  if (!selected) {
    throw new RangeError(
      `Retry ${retry} exceeds isolated published projects (0..${publishedProjects.length - 1}).`,
    );
  }
  return selected;
}

async function openSurface(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  const docs = surface(page);
  await expect(docs.getByRole("button", { name: "Add documents" })).toBeEnabled({
    timeout: 45_000,
  });
  return docs;
}

async function setFiles(docs: Locator, ...files: ReturnType<typeof pdf>[]) {
  await docs.locator("input[type=file]").setInputFiles(files);
}

async function publicHtml(page: Page, path: string) {
  return (await page.request.get(path)).text();
}

async function remove(page: Page, item: Locator, name: string, reason?: string) {
  await item.getByRole("button", { name: `Delete ${name}` }).click();
  const confirm = page.getByRole("dialog", { name: "Move document to Trash?", exact: true });
  await expect(confirm).toBeVisible();
  await expect(
    confirm.getByText(
      `${name} and its stored file move to Trash. You can restore them from Trash for 7 days.`,
      { exact: true },
    ),
  ).toBeVisible();
  const reasonField = confirm.getByRole("textbox", { name: "Reason", exact: true });
  if (reason) {
    await expect(reasonField).toBeVisible();
    await reasonField.fill(reason);
  } else {
    await expect(reasonField).toHaveCount(0);
  }
  await confirm.getByRole("button", { name: "Move to Trash", exact: true }).click();
  await expect(item).toHaveCount(0);
}

async function cleanupOwnUploads(page: Page, editPath: string, names: readonly string[]) {
  if (names.length === 0 || page.isClosed()) return;
  await page.setViewportSize({ width: 1280, height: 720 });
  const docs = await openSurface(page, editPath);
  for (const name of names) {
    const item = row(docs, name);
    if ((await item.count()) === 0) continue;
    await item.getByRole("button", { name: `Delete ${name}` }).click();
    const confirm = page.getByRole("dialog", { name: "Move document to Trash?", exact: true });
    await expect(confirm).toBeVisible();
    const reasonField = confirm.getByRole("textbox", { name: "Reason", exact: true });
    if ((await reasonField.count()) > 0) await reasonField.fill(correctionReason);
    await confirm.getByRole("button", { name: "Move to Trash", exact: true }).click();
    await expect(item).toHaveCount(0);
  }
}

async function measureNarrowActionLayout(
  page: Page,
  docs: Locator,
  item: Locator,
  publicName: string,
) {
  const publicToggle = visibility(item).locator("..");
  const download = item.getByRole("button", { name: `Download ${publicName}`, exact: true });
  const deleteAction = item.getByRole("button", { name: `Delete ${publicName}` });
  await expect(download).toBeVisible();
  await expect(deleteAction).toBeVisible();
  await page.waitForFunction(() => window.innerWidth === 320 && window.innerHeight === 850);
  const [docsEl, rowEl, toggleEl, downloadEl, deleteEl] = await Promise.all([
    docs.elementHandle(),
    item.elementHandle(),
    publicToggle.elementHandle(),
    download.elementHandle(),
    deleteAction.elementHandle(),
  ]);
  try {
    return await page.evaluate(
      async ({ docsNode, rowNode, toggleNode, downloadNode, deleteNode }) => {
        if (document.fonts?.ready) await document.fonts.ready;
        const rect = (el: Element | null): Rect | null => {
          if (!el?.isConnected) return null;
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height, centerY: y + height / 2 };
        };
        const sample = () => {
          const controls = {
            publicToggle: rect(toggleNode),
            download: rect(downloadNode),
            delete: rect(deleteNode),
          };
          const actionsEl = toggleNode?.parentElement ?? null;
          const style = actionsEl ? window.getComputedStyle(actionsEl) : null;
          const scrollWidth = docsNode?.scrollWidth ?? 0;
          const clientWidth = docsNode?.clientWidth ?? 0;
          return {
            viewport: {
              width: window.innerWidth,
              height: window.innerHeight,
              scrollX: window.scrollX,
              scrollY: window.scrollY,
            },
            surface: {
              rect: rect(docsNode),
              scrollWidth,
              clientWidth,
              overflow: scrollWidth - clientWidth,
            },
            documentOverflow:
              document.documentElement.scrollWidth - document.documentElement.clientWidth,
            rowRect: rect(rowNode),
            actions: style
              ? {
                  rect: rect(actionsEl),
                  display: style.display,
                  flexDirection: style.flexDirection,
                  flexWrap: style.flexWrap,
                  alignItems: style.alignItems,
                  gap: style.gap,
                }
              : null,
            controls,
            centerDeltas: {
              downloadVsPublicToggle:
                controls.publicToggle && controls.download
                  ? Math.abs(controls.download.centerY - controls.publicToggle.centerY)
                  : null,
              deleteVsPublicToggle:
                controls.publicToggle && controls.delete
                  ? Math.abs(controls.delete.centerY - controls.publicToggle.centerY)
                  : null,
            },
          };
        };
        const nextFrame = () =>
          new Promise<ReturnType<typeof sample>>((resolve) =>
            window.requestAnimationFrame(() => resolve(sample())),
          );
        let previous = await nextFrame();
        let previousKey = JSON.stringify(previous);
        for (let frames = 2; frames <= 6; frames += 1) {
          const current = await nextFrame();
          const currentKey = JSON.stringify(current);
          if (currentKey === previousKey) return { ...current, settled: true, frames };
          previous = current;
          previousKey = currentKey;
        }
        return { ...previous, settled: false, frames: 6 };
      },
      {
        docsNode: docsEl,
        rowNode: rowEl,
        toggleNode: toggleEl,
        downloadNode: downloadEl,
        deleteNode: deleteEl,
      },
    );
  } finally {
    await Promise.all(
      [docsEl, rowEl, toggleEl, downloadEl, deleteEl].map((handle) =>
        handle?.dispose().catch(() => {}),
      ),
    );
  }
}

async function capture(page: Page, docs: Locator, stage: string) {
  if (process.env.FTE_DOCUMENT_SHOTS !== "1") return;
  await mkdir(screenshotDirectory, { recursive: true });
  for (const width of [393, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      await docs.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
      await docs.screenshot({
        path: `${screenshotDirectory}/${stage}-${width}-${colorScheme}.png`,
        style: ".project-editor-sidebar, .admin-topbar { visibility: hidden !important; }",
      });
    }
  }
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(110_000);
  reactWarnings = collectReactWarnings(page);
  await page.addInitScript(() => localStorage.setItem("fte-admin-meetings-view", "list"));
  expect(await adminLogin(page)).toBe(true);
});

test.afterEach(async () => {
  if (reactWarnings) await reactWarnings.expectNone("document uploads");
});

test("Given a published project, two uploads start private, one publishes, and removal deletes its file and records history", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const project = publishedProjectForAttempt(testInfo.retry);
  const docs = await openSurface(page, `/admin${project}/edit`);
  const nonce = `${Date.now()}-r${testInfo.retry}`;
  const publicName = `Budget-${nonce}.pdf`;
  const privateName = `Field-notes-${nonce}.pdf`;
  const thirdName = `Program-${nonce}.pdf`;
  const ownUploads = new Set<string>();
  let publicContext: Awaited<ReturnType<typeof browser.newContext>> | null = null;
  let failed = false;

  try {
    await expect(docs.getByText("No documents yet.")).toHaveCount(0);
    await expect(docs.getByRole("group", { name: "Linked records" })).toBeVisible();
    await expect(docs.getByRole("group", { name: "Uploaded files" })).toHaveCount(0);
    ownUploads.add(publicName);
    ownUploads.add(privateName);
    await setFiles(docs, pdf(publicName), pdf(privateName));
    const shared = row(docs, publicName);
    const nonpublic = row(docs, privateName);
    await expect(visibility(shared)).not.toBeChecked({ timeout: 30_000 });
    await expect(visibility(nonpublic)).not.toBeChecked();
    expect(await publicHtml(page, project)).not.toContain(publicName);
    expect(await publicHtml(page, project)).not.toContain(privateName);
    await visibility(shared).focus();
    await page.keyboard.press("Space");
    await expect(visibility(shared)).toBeChecked();
    ownUploads.add(thirdName);
    await setFiles(docs, pdf(thirdName));
    await expect(visibility(row(docs, thirdName))).not.toBeChecked();
    await expect(docs.getByRole("group", { name: "Uploaded files" })).toBeVisible();
    await capture(page, docs, "both-groups");
    await page.setViewportSize({ width: 320, height: 850 });
    await expect(visibility(shared)).toHaveAccessibleName(`Show ${publicName} on public site`);
    await expect(shared.getByText("Public", { exact: true })).toBeVisible();
    const layout = await measureNarrowActionLayout(page, docs, shared, publicName);
    const snapshot = { project, retry: testInfo.retry, publicName, ...layout };
    const details = JSON.stringify(snapshot);
    await testInfo.attach(`narrow-action-layout-retry-${testInfo.retry}.json`, {
      body: JSON.stringify(snapshot, null, 2),
      contentType: "application/json",
    });
    const { publicToggle, download: downloadBox, delete: deleteBox } = layout.controls;
    expect(
      publicToggle && downloadBox && deleteBox,
      `Missing narrow action rect: ${details}`,
    ).toBeTruthy();
    if (!publicToggle || !downloadBox || !deleteBox) {
      throw new Error(`Missing narrow action rect: ${details}`);
    }
    for (const [name, box] of [
      ["publicToggle", publicToggle],
      ["download", downloadBox],
      ["delete", deleteBox],
    ] as const) {
      expect(box.height, `${name} height < 44px: ${details}`).toBeGreaterThanOrEqual(44);
      expect(box.width, `${name} width < 44px: ${details}`).toBeGreaterThanOrEqual(44);
      expect(
        Math.abs(box.centerY - publicToggle.centerY),
        `${name} centerY delta > 1px: ${details}`,
      ).toBeLessThanOrEqual(1);
    }
    expect(publicToggle.x, `publicToggle.x < download.x: ${details}`).toBeLessThan(downloadBox.x);
    expect(downloadBox.x, `download.x < delete.x: ${details}`).toBeLessThan(deleteBox.x);
    expect(
      layout.surface.scrollWidth,
      `Documents surface overflow > 1px: ${details}`,
    ).toBeLessThanOrEqual(layout.surface.clientWidth + 1);

    publicContext = await browser.newContext({ baseURL });
    const visitor = await publicContext.newPage();
    await visitor.goto(project);
    const published = visitor.getByRole("list", { name: "Documents", exact: true });
    await expect(published).toHaveCount(1);
    await expect(published.getByRole("listitem")).toHaveCount(1);
    const link = published.getByRole("link", { name: `Download ${publicName}` });
    const publicUrl = (await link.getAttribute("href"))!;
    expect((await visitor.request.get(publicUrl)).status()).toBe(200);
    await capture(visitor, published, "public-project");

    const download = page.waitForRequest(/\/api\/sandbox\/council-documents\/.*signature=/);
    await nonpublic.getByRole("button", { name: `Download ${privateName}`, exact: true }).click();
    const privateUrl = new URL((await download).url());
    const expires = Number(privateUrl.searchParams.get("expires"));
    expect(expires - Math.floor(Date.now() / 1000)).toBeGreaterThan(0);
    expect(expires - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(90);
    expect((await visitor.request.get(privateUrl.pathname)).status()).toBe(404);
    const downloaded = await visitor.request.get(privateUrl.href);
    expect(downloaded.status()).toBe(200);
    expect(await downloaded.body()).toEqual(pdfData);
    const html = await publicHtml(visitor, project);
    expect(html).not.toContain(privateName);
    expect(html).not.toContain(privateUrl.pathname);
    await remove(page, nonpublic, privateName);
    ownUploads.delete(privateName);
    expect((await visitor.request.get(privateUrl.href)).status()).toBe(404);
    const history = page.getByRole("button", { name: "History", exact: true });
    await history.click();
    const historyDialog = page.getByRole("dialog", { name: "History", exact: true });
    await expect(
      historyDialog.getByRole("listitem").filter({
        hasText: `Removed document ${privateName} by`,
      }),
    ).toBeVisible();
    await historyDialog.getByRole("button", { name: "Close", exact: true }).click();
    await test.step("An ever-public project file requires a reason to unpublish and remove", async () => {
      await visibility(shared).click();
      const unpublish = page.getByRole("dialog", { name: "Unpublish document?", exact: true });
      await expect(unpublish).toContainText("up to 90 seconds after issue");
      await expect(unpublish).toContainText("Downloaded copies cannot be recalled");
      const confirm = unpublish.getByRole("button", { name: "Unpublish", exact: true });
      await confirm.click();
      await expect(unpublish.getByRole("alert")).toContainText("at least 10 characters");
      expect((await visitor.request.get(publicUrl)).status()).toBe(200);
      await unpublish.getByRole("textbox", { name: "Reason", exact: true }).fill(correctionReason);
      await confirm.click();
      await expect(visibility(shared)).not.toBeChecked();
      expect((await visitor.request.get(publicUrl)).status()).toBe(404);
      await remove(page, shared, publicName, correctionReason);
      ownUploads.delete(publicName);
    });
    await remove(page, row(docs, thirdName), thirdName);
    ownUploads.delete(thirdName);
    expect((await visitor.request.get(publicUrl)).status()).toBe(404);
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    await publicContext?.close().catch(() => {});
    if (ownUploads.size > 0 && !page.isClosed()) {
      await cleanupOwnUploads(page, `/admin${project}/edit`, [...ownUploads]).catch((error) => {
        if (!failed) throw error;
      });
    }
  }
});

test("Given a draft project, a public-marked file stays hidden and invalid PDFs fail inline", async ({
  page,
}) => {
  await page.goto("/admin/projects");
  await page.getByRole("button", { name: "New project", exact: true }).click();
  const create = page.getByRole("dialog", { name: "New project", exact: true });
  const name = `Document draft ${Date.now()}`;
  await create.locator("#new-project-name").fill(name);
  await create.locator("#new-project-summary").fill("Document visibility browser fixture.");
  await create.getByRole("radio", { name: "Proposed" }).check();
  await create.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/projects\/document-draft-.+\/edit/);
  const docs = surface(page);
  await expect(docs.getByRole("button", { name: "Add documents" })).toBeEnabled();
  await expect(docs.getByText("No documents yet.")).toBeVisible();
  await capture(page, docs, "empty");
  const invalid = "Renamed-executable.pdf";
  const oversize = "Oversize.pdf";
  const document = "Draft-public.pdf";
  const transient = "Transient.pdf";
  await page.route(
    (url) => url.pathname === "/api/admin/documents" && url.searchParams.get("name") === transient,
    (route) =>
      route.fulfill({
        status: 503,
        json: { ok: false, error: { message: "Storage unavailable. Try again." } },
      }),
    { times: 1 },
  );
  const upload = page.waitForResponse(
    (response) =>
      response.status() === 201 &&
      new URL(response.url()).pathname === "/api/admin/documents" &&
      new URL(response.url()).searchParams.get("name") === document,
  );
  await setFiles(
    docs,
    pdf(document),
    pdf(invalid, Buffer.from("MZ executable")),
    pdf(oversize, Buffer.alloc(12 * 1024 * 1024)),
    pdf(transient),
  );
  await expect(row(docs, invalid).getByRole("alert")).toContainText("valid PDF");
  await expect(row(docs, oversize).getByRole("alert")).toContainText("10 MB");
  for (const name of [invalid, oversize]) {
    await expect(
      row(docs, name).getByRole("button", { name: `Retry upload of ${name}`, exact: true }),
    ).toHaveCount(0);
    await expect(row(docs, name).getByRole("button", { name: `Dismiss ${name}` })).toBeVisible();
  }
  await expect(row(docs, transient).getByRole("alert")).toContainText("Storage unavailable");
  await capture(page, docs, "upload-error");
  await row(docs, transient)
    .getByRole("button", { name: `Retry upload of ${transient}`, exact: true })
    .click();
  await expect(visibility(row(docs, transient))).not.toBeChecked();
  await row(docs, oversize)
    .getByRole("button", { name: `Dismiss ${oversize}` })
    .click();
  await expect(row(docs, oversize)).toHaveCount(0);
  await row(docs, invalid)
    .getByRole("button", { name: `Dismiss ${invalid}` })
    .click();
  await expect(visibility(row(docs, document))).toBeEnabled();
  await visibility(row(docs, document)).click();
  await expect(visibility(row(docs, document))).toBeChecked();
  await setFiles(docs, pdf("Agenda.pdf"));
  await expect(visibility(row(docs, "Agenda.pdf"))).not.toBeChecked();
  await capture(page, docs, "three-files");
  const {
    data: { id },
  } = await (await upload).json();
  expect((await page.request.get(`/api/documents/projects/${id}`)).status()).toBe(404);
  const publicPath = new URL(page.url()).pathname.replace(/^\/admin/, "").replace(/\/edit$/, "");
  expect(await publicHtml(page, publicPath)).not.toContain(document);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(visibility(row(docs, document))).toBeChecked();
  await expect(row(docs, invalid)).toHaveCount(0);
  await expect(row(docs, oversize)).toHaveCount(0);
  const download = page.waitForRequest(/\/api\/sandbox\/council-documents\/.*signature=/);
  await row(docs, document)
    .getByRole("button", { name: `Download ${document}`, exact: true })
    .click();
  const url = (await download).url();
  expect((await page.request.get(url)).status()).toBe(200);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const confirmation = page.getByRole("dialog", {
    name: `Move “${name}” to Trash?`,
    exact: true,
  });
  await confirmation.getByRole("textbox", { name: /^Type .* to confirm$/ }).fill(name);
  await confirmation
    .getByLabel("Reason (at least 10 characters)")
    .fill("Remove this disposable upload fixture.");
  await confirmation.getByRole("button", { name: "Move to Trash", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/projects$/);
  expect((await page.request.get(url)).status()).toBe(404);
  const listUrl = new URL((await upload).url());
  for (const field of ["name", "upload", "size", "index"]) listUrl.searchParams.delete(field);
  expect(listUrl.searchParams.get("projectId")).toBeTruthy();
  expect(listUrl.searchParams.get("termId")).toBeTruthy();
  expect((await page.request.get(listUrl.href)).status()).toBe(404);
});

test("Given term finances and a held meeting, published files disappear from public lists and downloads after deletion", async ({
  page,
  request,
}) => {
  const publicPages = ["/", "/publication/ay-2026-2027-first-semester"];
  const name = `Term-budget-${Date.now()}.pdf`;
  const finance = await openSurface(page, "/admin/finances");
  await setFiles(finance, pdf(name));
  await expect(visibility(row(finance, name))).not.toBeChecked();
  expect(await publicHtml(page, "/")).not.toContain(name);
  await visibility(row(finance, name)).click();
  await expect(visibility(row(finance, name))).toBeChecked();
  await expect.poll(() => publicHtml(page, "/")).toContain(name);
  const financeUrl =
    await test.step("The homepage finance switch controls listing and direct download together", async () => {
      await page.goto("/");
      const downloadUrl = (await page
        .getByRole("link", { name: `Download ${name}` })
        .getAttribute("href"))!;
      await page.goto("/admin/settings");
      const showFinances = page.getByRole("switch", { name: "Show Finances", exact: true });
      const save = page.getByRole("button", { name: "Save changes", exact: true });
      const saveSettings = async () => {
        await save.click();
        await expect(save).toHaveCount(0);
      };
      expect((await page.request.get(downloadUrl, { maxRedirects: 0 })).status()).toBe(307);
      try {
        await showFinances.uncheck();
        await saveSettings();
        await expect.poll(() => publicHtml(page, "/")).not.toContain(name);
        expect((await page.request.get(downloadUrl, { maxRedirects: 0 })).status()).toBe(404);
      } finally {
        await showFinances.check();
        if (await save.isVisible()) await saveSettings();
      }
      await expect.poll(() => publicHtml(page, "/")).toContain(name);
      expect((await page.request.get(downloadUrl, { maxRedirects: 0 })).status()).toBe(307);
      return downloadUrl;
    });
  for (const path of publicPages) expect(await (await request.get(path)).text()).toContain(name);
  await remove(page, row(await openSurface(page, "/admin/finances"), name), name, correctionReason);
  for (const path of publicPages)
    expect(await (await request.get(path)).text()).not.toContain(name);
  expect((await request.get(financeUrl, { maxRedirects: 0 })).status()).toBe(404);

  await page.goto("/admin/meetings?when=past");
  await expect(page.locator(".meetings-view[data-ready='true']")).toBeVisible();
  const meetingLink = page.getByRole("link", { name: /Open details for/ }).first();
  await expect(meetingLink).toBeVisible();
  await meetingLink.click();
  const detail = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("tab", { name: "Documents", exact: true }) });
  await detail.getByRole("tab", { name: "Documents", exact: true }).click();
  const meetings = detail.getByRole("region", { name: "Documents", exact: true });
  await expect(meetings.getByRole("button", { name: "Add documents" })).toBeEnabled();
  const minutes = `Meeting-agenda-${Date.now()}.pdf`;
  await setFiles(meetings, pdf(minutes));
  await expect(visibility(row(meetings, minutes))).not.toBeChecked();
  expect(await publicHtml(page, "/")).not.toContain(minutes);
  await visibility(row(meetings, minutes)).click();
  await expect(visibility(row(meetings, minutes))).toBeChecked();
  const downloadLink = new RegExp(
    `href="(/api/documents/meetings/[a-f0-9-]+)"[^>]*aria-label="Download ${minutes}"`,
  );
  const homepage = await request.get("/");
  const meetingUrl = (await homepage.text()).match(downloadLink)?.[1];
  expect(meetingUrl).toBeDefined();
  for (const path of publicPages) expect(await (await request.get(path)).text()).toContain(minutes);
  expect((await request.get(meetingUrl!, { maxRedirects: 0 })).status()).toBe(307);
  await remove(page, row(meetings, minutes), minutes, correctionReason);
  for (const path of publicPages)
    expect(await (await request.get(path)).text()).not.toContain(minutes);
  expect((await request.get(meetingUrl!, { maxRedirects: 0 })).status()).toBe(404);
});
