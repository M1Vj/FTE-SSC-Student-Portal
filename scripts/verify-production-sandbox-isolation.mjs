import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = resolve(fileURLToPath(new URL("../", import.meta.url)));
const nextBin = join(dirname(require.resolve("next/package.json")), "dist/bin/next");

const SYNTHETIC_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=",
  "base64",
);
const SYNTHETIC_JPG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==",
  "base64",
);

async function pickFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}

async function waitForHealth(baseUrl, child, getStderr) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Production server exited early with code ${child.exitCode}: ${getStderr()}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`, {
        redirect: "manual",
        signal: AbortSignal.timeout(2_000),
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const body = await response.json();
        if (body?.service === "fte-ssc-board") return { status: response.status, body };
      }
    } catch {
      /* Server is still starting. */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health: ${getStderr()}`);
}

async function stopChild(child) {
  if (child.exitCode !== null || child.killed) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
      resolve();
    }, 5_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

async function main() {
  const scope = createHash("sha256").update(root).digest("hex").slice(0, 16);
  const mediaName = `${randomUUID()}.png`;
  const portraitName = `${randomUUID()}.jpg`;
  const docName = `${randomUUID()}.pdf`;

  const seededFiles = [
    join(tmpdir(), "fte-admin-public-media", scope, "events", mediaName),
    join(tmpdir(), "fte-officer-portraits", scope, "officer-portraits", "OFF-001", portraitName),
  ];

  await mkdir(dirname(seededFiles[0]), { recursive: true });
  await mkdir(dirname(seededFiles[1]), { recursive: true });
  await writeFile(seededFiles[0], SYNTHETIC_PNG, { mode: 0o600 });
  await writeFile(seededFiles[1], SYNTHETIC_JPG, { mode: 0o600 });

  const port = await pickFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let stderr = "";
  const child = spawn(
    process.execPath,
    [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: root,
      env: {
        ...process.env,
        NODE_ENV: "production",
        FTE_DATA_MODE: "sandbox",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
  });

  try {
    const { status: healthStatus, body: health } = await waitForHealth(
      baseUrl,
      child,
      () => stderr,
    );
    // In NODE_ENV=production with no Supabase config, even FTE_DATA_MODE=sandbox
    // must fail closed to unavailable rather than advertising a healthy sandbox.
    assert.equal(healthStatus, 503, `Expected 503 fail-closed health, got ${healthStatus}`);
    assert.equal(health.service, "fte-ssc-board");
    assert.equal(health.ok, false);
    assert.equal(health.publicDataMode, "unavailable");
    assert.equal(health.adminMode, "unavailable");
    assert.equal(health.supabaseConfigured, false);
    assert.equal(health.e2eFixtureEligible, undefined);
    assert.equal(health.e2eLoginLimit, undefined);
    assert.equal(health.e2eClearanceIsolated, undefined);

    const mediaRes = await fetch(`${baseUrl}/api/sandbox/admin-media/events/${mediaName}`, {
      redirect: "manual",
    });
    const mediaBytes = Buffer.from(await mediaRes.arrayBuffer());
    assert.equal(mediaRes.status, 404, "admin-media sandbox route must return 404 in production");
    assert.equal(mediaBytes.byteLength, 0, "admin-media sandbox route must leak zero bytes");
    assert.equal(mediaBytes.includes(SYNTHETIC_PNG), false);

    const portraitRes = await fetch(
      `${baseUrl}/api/sandbox/officer-portraits/OFF-001/${portraitName}`,
      { redirect: "manual" },
    );
    const portraitBytes = Buffer.from(await portraitRes.arrayBuffer());
    assert.equal(
      portraitRes.status,
      404,
      "officer-portraits sandbox route must return 404 in production",
    );
    assert.equal(
      portraitBytes.byteLength,
      0,
      "officer-portraits sandbox route must leak zero bytes",
    );
    assert.equal(portraitBytes.includes(SYNTHETIC_JPG), false);

    const future = String(Math.floor(Date.now() / 1000) + 300);
    const fakeSig = "a".repeat(64);
    for (const docUrl of [
      `${baseUrl}/api/sandbox/council-documents/${docName}`,
      `${baseUrl}/api/sandbox/council-documents/${docName}?exp=${future}&sig=${fakeSig}&download=sample.pdf&expires=${future}&signature=${fakeSig}`,
    ]) {
      const docRes = await fetch(docUrl, { redirect: "manual" });
      const docBytes = Buffer.from(await docRes.arrayBuffer());
      assert.equal(
        docRes.status,
        404,
        `council-documents sandbox route must return 404 in production (${docUrl})`,
      );
      assert.equal(docBytes.includes(Buffer.from("%PDF-")), false);
      assert.equal(docBytes.includes(Buffer.from("FTE-SYNTHETIC-ISOLATION-MARKER")), false);
    }

    for (const adminPath of [
      "/admin/ui-kit",
      "/admin/ui-kit?rosterHarness=1",
      "/admin/ui-kit?clearanceHarness=setup",
      "/admin/roster",
    ]) {
      const res = await fetch(`${baseUrl}${adminPath}`, { redirect: "manual" });
      const body = await res.text();
      assert.equal(res.status, 307, `${adminPath} must redirect unauthenticated users with 307`);
      const location = res.headers.get("location") ?? "";
      assert.equal(
        new URL(location, baseUrl).pathname,
        "/access",
        `${adminPath} must redirect to /access (got ${location})`,
      );
      for (const forbidden of [
        "admin-kit-route",
        "Practice roster",
        "Set up clearance",
        "Checking clearance access",
      ]) {
        assert.equal(
          body.includes(forbidden),
          false,
          `${adminPath} redirect body must not leak ${forbidden}`,
        );
      }
    }

    console.log("Production sandbox isolation verified on", baseUrl);
  } finally {
    await stopChild(child);
    await Promise.all(seededFiles.map((file) => rm(file, { force: true }).catch(() => {})));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
