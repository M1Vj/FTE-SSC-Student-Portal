import { expect, test, type Page, type Route } from "@playwright/test";
import { adminLogin } from "./helpers/admin-login.mjs";
import { afterPaymentRateLimit, paymentUiWrite } from "./helpers/payments-rate-limit";

test.setTimeout(180_000);

async function expectSavedPassword(page: Page) {
  await expect(page.getByText("Password saved", { exact: true })).toBeVisible();
  await expect(page.getByText("The password is stored securely and stays hidden.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Replace password", exact: true })).toBeVisible();
}

async function seedSmtp(page: Page) {
  await adminLogin(page);
  const current = await (await page.request.get("/api/admin/settings/smtp")).json();
  const response = await afterPaymentRateLimit(page, () =>
    page.request.post("/api/admin/settings/smtp", {
      headers: { Origin: "http://localhost:3002" },
      data: {
        action: "save",
        version: current.version,
        host: "smtp.verify.invalid",
        port: 465,
        security: "tls",
        username: "synthetic",
        password: "synthetic-original",
        fromName: "Synthetic verification",
        fromAddress: "sender@example.invalid",
        replyTo: "",
      },
    }),
  );
  expect(response.ok(), await response.text()).toBe(true);
  // Use the real startup reads, but give each response a different fictional sender
  // name. This lets the test see when the last response has reached the rendered form.
  const path = "**/api/admin/settings/smtp";
  let reads = 0;
  let finished = 0;
  let lastSender = "";
  const failedReads: string[] = [];
  let tail = Promise.resolve();
  const initialize = (route: Route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const id = ++reads;
    const response = route.fetch().then(
      (value) => ({ value }),
      () => ({ value: null }),
    );
    tail = tail.then(async () => {
      const { value } = await response;
      try {
        if (!value) {
          failedReads.push(`Read ${id} failed to reach the fixture`);
          await route.abort();
          return;
        }
        if (!value.ok()) {
          failedReads.push(`Read ${id} returned HTTP ${value.status()}`);
          await route.fulfill({ response: value });
          return;
        }
        const state = await value.json();
        lastSender = `Synthetic startup read ${id}`;
        await route.fulfill({
          response: value,
          json: { ...state, config: { ...state.config, fromName: lastSender } },
        });
        // Keep responses ordered, but don't wait for retired reads to render.
        // The final assertion checks that the latest sender reached the form.
      } catch {
        failedReads.push(`Read ${id} could not be delivered`);
        await route.abort().catch(() => undefined);
      } finally {
        finished++;
      }
    });
    return tail;
  };
  await page.route(path, initialize);
  try {
    await page.goto("/admin/settings?tab=email");
    await expect
      .poll(
        () => {
          if (failedReads.length) return failedReads.join("; ");
          return reads > 0 && finished === reads ? "ready" : "waiting for SMTP settings";
        },
        { message: "Every initial SMTP settings read succeeds" },
      )
      .toBe("ready");
    await expect(page.getByLabel("From name")).toHaveValue(lastSender);
    await expectSavedPassword(page);
    await expect(page.getByLabel("SMTP host")).toHaveValue("smtp.verify.invalid");
  } finally {
    await page.unroute(path, initialize);
  }
}

test("Scenario: an incomplete SMTP destination edit stays local until explicit replacement", async ({
  page,
}) => {
  await seedSmtp(page);
  let writes = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/admin/settings/smtp")) writes++;
  });
  await page.getByLabel("SMTP host").fill("smtp.changed.invalid");
  await page.getByRole("button", { name: "Save email settings", exact: true }).click();
  await expect(page.getByLabel(/^Password\s*\*?$/)).toBeFocused();
  expect(writes).toBe(0);
  const state = await (await page.request.get("/api/admin/settings/smtp")).json();
  expect(state).toMatchObject({ passwordSaved: true, config: { host: "smtp.verify.invalid" } });
  await page.getByLabel(/^Password\s*\*?$/).fill("synthetic-replacement");
  await paymentUiWrite(page, "/api/admin/settings/smtp", () =>
    page.getByRole("button", { name: "Save email settings", exact: true }).click(),
  );
  await expect(
    page.getByRole("status").filter({ hasText: "Email settings saved." }),
  ).toBeAttached();
  await expectSavedPassword(page);
  await expect(page.getByLabel(/^Password\s*\*?$/)).toHaveCount(0);
  await expect(page.getByLabel("SMTP host")).toHaveValue("smtp.changed.invalid");
});

test("Scenario: SMTP save preserves a newer replacement typed while its response is pending", async ({
  page,
}) => {
  await seedSmtp(page);
  let release!: () => void;
  let reached!: () => void;
  const holding = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const writes: Record<string, unknown>[] = [];
  let firstSave: { host: unknown; response: unknown } | undefined;
  page.on("response", (response) => {
    const request = response.request();
    if (
      response.status() !== 429 &&
      request.method() === "POST" &&
      request.url().endsWith("/api/admin/settings/smtp")
    )
      writes.push(request.postDataJSON());
  });
  // A read of settings must not consume the one save response this test holds.
  let heldSave = false;
  await page.route("**/api/admin/settings/smtp", async (route) => {
    if (route.request().method() !== "POST" || heldSave) return route.continue();
    heldSave = true;
    const response = await afterPaymentRateLimit(page, () => route.fetch());
    firstSave = {
      host: route.request().postDataJSON().host,
      response: await response.json().catch(() => null),
    };
    reached();
    await holding;
    await route.fulfill({ response });
  });
  await page.getByRole("button", { name: "Replace password", exact: true }).click();
  await page.getByLabel("SMTP host").fill("smtp.pending.invalid");
  await page.getByLabel(/^Password\s*\*?$/).fill("synthetic-first");
  await page.getByRole("button", { name: "Save email settings", exact: true }).click();
  await pending;
  const password = page.getByLabel(/^Password\s*\*?$/);
  try {
    expect(firstSave).toMatchObject({
      host: "smtp.pending.invalid",
      response: { passwordSaved: true, config: { host: "smtp.pending.invalid" } },
    });
    await expect(password).toBeEnabled();
    await password.fill("synthetic-newer-intent");
    await page.getByLabel("From name").fill("Newer synthetic name");
  } finally {
    release();
  }
  await expect(
    page.getByRole("button", { name: "Save email settings", exact: true }),
  ).toBeEnabled();
  await expect(password).toHaveValue("synthetic-newer-intent");
  await expect(page.getByLabel("From name")).toHaveValue("Newer synthetic name");
  expect(writes).toHaveLength(1);
  expect(writes[0].password).toBe("synthetic-first");
  await paymentUiWrite(page, "/api/admin/settings/smtp", () =>
    page.getByRole("button", { name: "Save email settings", exact: true }).click(),
  );
  await expect(
    page.getByRole("status").filter({ hasText: "Email settings saved." }),
  ).toBeAttached();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({
    version: Number(writes[0].version) + 1,
    password: "synthetic-newer-intent",
    fromName: "Newer synthetic name",
  });
  await expectSavedPassword(page);
  await expect(password).toHaveCount(0);
});
