import { createServer, request } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  makeDocumentsRequestPolicy,
  canShowTestImageInline,
  isTestDevSocketPath,
} from "./feedback-readonly-policy.mjs";
import { assertSandbox } from "../helpers/admin-login.mjs";
import { fixtureMessage, makeFakeFeedbackRetry } from "./feedback-fake-retry-counted.mjs";
import { chromium, devices, expect } from "@playwright/test";
import {
  assertFinishedFakeSends,
  finishAfterShutdown,
  makeOuterSocketRefusals,
  recordInnerSocketRefusal,
  responseRefusalCategory,
} from "./replay-guard-checks.mjs";

const origin = "http://localhost:3002";
const width = Number(process.argv[2]);
const semester = process.argv[3];
if (![320, 393, 1440].includes(width) || !["default", "archived"].includes(semester)) {
  throw Error("Use a pinned phone or desktop width and a known fictional semester.");
}
const term = "ay-2025-2026-second-semester";
const query = semester === "archived" ? "?term=" + term : "";
const upstreamOrigin = "http://127.0.0.1:3002";
const listen = async (s) => {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return "http://127.0.0.1:" + s.address().port;
};
const tracked = execFileSync("git", ["ls-files", "-z", "public/"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
});
const allowPath = makeDocumentsRequestPolicy({
  origin,
  terms: semester === "archived" ? [term] : [],
  publicAssets: tracked
    .split("\0")
    .filter(Boolean)
    .map((file) => file.slice(6)),
});
const host = new URL(origin).host;
await assertSandbox(origin);
const refused = [];
let localBackgroundRefusals = 0;
const fake = makeFakeFeedbackRetry(origin);
let downloads = 0;
let closing = false;
const proxy = createServer(async (req, res) => {
  if (await fake.handle(req, res)) return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return res.writeHead(403).end();
  }
  const path = allowPath(req.method, req.url);
  if (closing || !path) {
    const category =
      url.origin !== origin
        ? "foreign"
        : url.pathname.startsWith("/_next/")
          ? "framework"
          : "other";
    refused.push(closing ? "after-close" : category);
    fake.freeze();
    return res.writeHead(403, { "Cache-Control": "no-store" }).end();
  }
  if (
    semester === "archived" &&
    req.method === "GET" &&
    url.pathname === "/feedback" &&
    url.searchParams.get("term") === term &&
    url.searchParams.has("_rsc") &&
    req.headers.rsc === "1"
  ) {
    localBackgroundRefusals++;
    fake.freeze();
    return res.writeHead(403, { "Cache-Control": "no-store" }).end();
  }
  const headers = { Host: host };
  for (const name of [
    "accept",
    "accept-language",
    "rsc",
    "next-router-state-tree",
    "next-router-prefetch",
    "next-router-segment-prefetch",
    "next-url",
  ]) {
    const value = req.headers[name];
    if (typeof value === "string" && value.length <= 16000) headers[name] = value;
  }
  const upstream = request(
    new URL(path, upstreamOrigin),
    { method: req.method, headers },
    (incomingRes) => {
      const status = incomingRes.statusCode ?? 500;
      const imageInline = canShowTestImageInline({
        method: req.method,
        target: req.url,
        dest: req.headers["sec-fetch-dest"],
        type: incomingRes.headers["content-type"],
        disposition: incomingRes.headers["content-disposition"],
        requestPolicy: allowPath,
        origin,
      });
      if (
        status < 200 ||
        status >= 300 ||
        (incomingRes.headers["content-disposition"] && !imageInline) ||
        /^application\/pdf(?:;|$)/i.test(incomingRes.headers["content-type"] ?? "")
      ) {
        fake.freeze();
        refused.push(responseRefusalCategory(incomingRes.headers["content-disposition"]));
        incomingRes.destroy();
        return res.writeHead(403, { "Cache-Control": "no-store" }).end();
      }
      const reply = { "Cache-Control": "no-store" };
      for (const name of [
        "content-type",
        "content-encoding",
        "content-security-policy",
        "x-content-type-options",
        "referrer-policy",
        "vary",
        "cross-origin-opener-policy",
        "cross-origin-resource-policy",
        "permissions-policy",
        "link",
      ]) {
        if (typeof incomingRes.headers[name] === "string") reply[name] = incomingRes.headers[name];
      }
      res.writeHead(status, reply);
      incomingRes.pipe(res);
    },
  );
  upstream.setTimeout(8000, () => upstream.destroy());
  res.on("close", () => upstream.destroy());
  upstream.on("error", () => res.destroy());
  req.on("aborted", () => upstream.destroy());
  upstream.end();
});
const openPairs = new Set();
const outerSocketRefusals = makeOuterSocketRefusals(fake);
const httpInside = createServer({ maxHeaderSize: 8192 }, (_req, res) => {
  recordInnerSocketRefusal(refused, fake);
  res.writeHead(403, { Connection: "close" }).end();
});
const denyUpgrade = (socket) => {
  recordInnerSocketRefusal(refused, fake);
  socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
};
httpInside.on("clientError", (_error, socket) => socket.destroy());
httpInside.on("upgrade", (req, socket, head) => {
  const key = req.headers["sec-websocket-key"];
  const allowed =
    !closing &&
    head.length === 0 &&
    isTestDevSocketPath(req.url) &&
    req.method === "GET" &&
    req.headers.host === new URL(origin).host &&
    req.headers.origin === origin &&
    req.headers.upgrade?.toLowerCase() === "websocket" &&
    req.headers["sec-websocket-version"] === "13" &&
    typeof key === "string" &&
    /^[A-Za-z0-9+/]{22}==$/.test(key);
  if (!allowed) return denyUpgrade(socket);
  const upstream = request(new URL(req.url, upstreamOrigin), {
    method: "GET",
    agent: false,
    headers: {
      Host: host,
      Connection: "Upgrade",
      Upgrade: "websocket",
      Origin: origin,
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": key,
    },
  });
  upstream.on("upgrade", (res, target, firstBytes) => {
    if (
      closing ||
      res.headers.upgrade?.toLowerCase() !== "websocket" ||
      res.headers["sec-websocket-accept"] !==
        createHash("sha1")
          .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
          .digest("base64")
    ) {
      target.destroy();
      return denyUpgrade(socket);
    }
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: " +
        res.headers["sec-websocket-accept"] +
        "\r\n\r\n",
    );
    if (firstBytes.length) socket.write(firstBytes);
    openPairs.add(socket);
    socket.on("close", () => {
      openPairs.delete(socket);
      target.destroy();
    });
    socket.on("error", () => target.destroy());
    target.on("close", () => socket.destroy());
    target.on("error", () => socket.destroy());
    socket.pipe(target).pipe(socket);
  });
  upstream.setTimeout(5000, () => upstream.destroy());
  upstream.on("response", (res) => {
    res.destroy();
    denyUpgrade(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("close", () => upstream.destroy());
  upstream.end();
});
proxy.on("connect", (req, socket, head) => {
  if (closing || head.length || req.url !== new URL(origin).host) {
    return outerSocketRefusals.deny(socket);
  }
  socket.setTimeout(2000, () => socket.destroy());
  socket.write("HTTP/1.1 200 Connection Established\r\n\r\n", () => {
    httpInside.emit("connection", socket);
  });
});
proxy.on("upgrade", outerSocketRefusals.onUpgrade);
const proxyOrigin = await listen(proxy);
let browser;
async function checkFeedback() {
  browser = await chromium.launch({ proxy: { server: proxyOrigin, bypass: "<-loopback>" } });
  assert.equal(browser.version(), "159.0.8154.6");
  const context = await browser.newContext({
    ...devices["Desktop Chrome"],
    serviceWorkers: "block",
    acceptDownloads: false,
    viewport: { width, height: 875 },
  });
  const page = await context.newPage();
  page.on("download", () => downloads++);
  assert.equal((await page.goto(origin + "/contact" + query, { timeout: 25000 })).status(), 200);
  const link = page.getByRole("link", { name: "Suggestions & feedback form", exact: true });
  assert.equal(await link.getAttribute("href"), "/feedback" + query);
  const tabTo = async (locator) => {
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press("Tab");
      if (await locator.evaluate((el) => document.activeElement === el)) return;
    }
    throw Error("Keyboard never reached the control");
  };
  await tabTo(link);
  await page.keyboard.press("Enter");
  await page.waitForURL(origin + "/feedback" + query);
  const opener = page.getByRole("button", { name: "Share feedback", exact: true });
  assert.deepEqual([refused.length, localBackgroundRefusals, outerSocketRefusals.count], [0, 0, 0]);
  await tabTo(opener);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Suggestions & feedback", exact: true });
  const field = dialog.getByRole("combobox", { name: "Feedback type" });
  await expect(field).toBeFocused();
  const confirmation = page.getByRole("status").filter({
    hasText: /^Your feedback was sent to the council\.$/,
  });
  await expect(confirmation).toHaveCount(0);
  const draft = dialog.getByRole("textbox", { name: "Message", exact: true });
  await tabTo(draft);
  await page.keyboard.insertText(fixtureMessage);
  const send = dialog.getByRole("button", { name: "Send feedback", exact: true });
  await tabTo(send);
  const first = page.waitForResponse((r) => r.url() === origin + "/api/feedback");
  await page.keyboard.press("Enter");
  assert.equal((await first).status(), 429);
  await expect(dialog.getByRole("status")).toHaveText(
    "Too many attempts. Wait a minute before trying again. Your draft is still here.",
  );
  await expect(draft).toHaveValue(fixtureMessage);
  await expect(confirmation).toHaveCount(0);
  await expect(send).toBeEnabled();
  const visible = await send.evaluate((el) => {
    const { left, right } = el.getBoundingClientRect();
    return {
      pageFits: document.documentElement.scrollWidth <= innerWidth,
      buttonFits: left >= 0 && right <= innerWidth,
    };
  });
  assert.deepEqual(visible, { pageFits: true, buttonFits: true });
  await page.waitForTimeout(61000);
  assert.deepEqual([refused.length, localBackgroundRefusals, outerSocketRefusals.count], [0, 0, 0]);
  assert.deepEqual([fake.attempts, fake.count, fake.rejected], [1, 1, 0]);
  await expect(confirmation).toHaveCount(0);
  if (!(await send.evaluate((el) => document.activeElement === el))) await tabTo(send);
  const second = page.waitForResponse((r) => r.url() === origin + "/api/feedback");
  await page.keyboard.press("Enter");
  assert.equal((await second).status(), 200);
  await expect(confirmation).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(field).toBeFocused();
  await expect(draft).toHaveValue("");
  assert.deepEqual([fake.attempts, fake.count, fake.rejected], [2, 2, 0]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.goBack({ waitUntil: "domcontentloaded" });
  assert.equal(page.url(), origin + "/contact" + query);
  await expect(page.getByRole("heading", { name: "Contact", exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content", exact: true })).toBeFocused();
  fake.freeze();
  closing = true;
  for (const socket of openPairs) socket.destroy();
  await context.close();
  return visible;
}

async function closeReplay() {
  fake.freeze();
  closing = true;
  for (const socket of openPairs) socket.destroy();
  try {
    await browser?.close();
  } finally {
    await new Promise((resolve, reject) =>
      proxy.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

try {
  const visible = await finishAfterShutdown(checkFeedback, closeReplay);

  // Check and report only after browser and proxy shutdown completes.
  assertFinishedFakeSends(fake);
  assert.equal(downloads, 0);
  assert.deepEqual([refused.length, localBackgroundRefusals, outerSocketRefusals.count], [0, 0, 0]);
  console.log(
    JSON.stringify({
      width,
      semester,
      keptDraft: true,
      noAutoRetryDuring61000ms: true,
      backKeptSemester: true,
      firstTabSkipLink: true,
      manualRetry: true,
      clearedDraft: true,
      confirmationAfterManualRetry: true,
      focusRestored: true,
      visible,
      localBackgroundRefusals,
      fixturePosts: fake.count,
      allPostAttempts: fake.attempts,
      rejectedPostAttempts: fake.rejected,
      downloads,
      refused,
    }),
  );
} catch {
  console.log(
    JSON.stringify({
      width,
      semester,
      passed: false,
      refused,
      refusedOuterSockets: outerSocketRefusals.count,
      localBackgroundRefusals,
      downloads,
      fixturePosts: fake.count,
      allPostAttempts: fake.attempts,
      rejectedPostAttempts: fake.rejected,
    }),
  );
  throw new Error("Guarded Feedback replay failed. See the category summary above.");
}
