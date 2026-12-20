import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import test from "node:test";

const generator = new URL("../scripts/setup-local-admin.mjs", import.meta.url);
const nextRequire = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const parserPath = nextRequire.resolve("@next/env");

async function fixture() {
  const { readFileSync } = await import("node:fs");
  const { createRequire } = await import("node:module");
  const { createContext, SourceTextModule, SyntheticModule } = await import("node:vm");
  const { fileURLToPath } = await import("node:url");
  const { generator, parserPath, email } = JSON.parse(process.argv.at(-1));
  const calls = [];
  let content;
  let privateOpen = false;
  const fakeProcess = { argv: ["node", generator, "--email", email], exitCode: 0 };
  const context = createContext({ URL, process: fakeProcess, console: { log() {}, error() {} } });
  const imports = {
    "node:url": { fileURLToPath },
    "node:fs/promises": {
      async lstat() {
        calls.push("lstat");
        throw Object.assign(new Error("Fixture file does not exist"), { code: "ENOENT" });
      },
      async open(path, flags, mode) {
        calls.push("open");
        privateOpen =
          path === fileURLToPath(new URL("../.env", generator)) && flags === "wx" && mode === 0o600;
        return {
          async writeFile(bytes, encoding) {
            if (encoding !== "utf8") throw new Error("Unexpected encoding");
            calls.push("writeFile");
            content = bytes;
          },
          async sync() {
            calls.push("sync");
          },
          async close() {
            calls.push("close");
          },
        };
      },
    },
    "node:crypto": {
      randomBytes(size) {
        calls.push("random:" + size);
        return Buffer.alloc(size, 0xab);
      },
      scryptSync() {
        calls.push("scrypt");
        return Buffer.alloc(64, 0xcd);
      },
    },
  };
  const script = new SourceTextModule(readFileSync(new URL(generator), "utf8"), {
    context,
    initializeImportMeta(meta) {
      meta.url = generator;
    },
  });
  await script.link((specifier) => {
    if (!Object.hasOwn(imports, specifier)) throw new Error("Unexpected generator import");
    const values = imports[specifier];
    return new SyntheticModule(
      Object.keys(values),
      function () {
        for (const [name, value] of Object.entries(values)) this.setExport(name, value);
      },
      { context },
    );
  });
  await script.evaluate();
  await new Promise(setImmediate);

  const result = { status: fakeProcess.exitCode, calls };
  if (content !== undefined) {
    const requireParser = createRequire(parserPath);
    const { processEnv } = requireParser(parserPath);
    const [parsed] = processEnv([{ path: ".env", contents: content, env: {} }]);
    result.correctEmail = parsed.LOCAL_ADMIN_EMAIL === email;
    result.correctHash =
      parsed.LOCAL_ADMIN_PASSWORD_HASH === "scrypt$" + "ab".repeat(16) + "$" + "cd".repeat(64);
    result.privateOpen = privateOpen;
  }
  console.log(JSON.stringify(result));
}

function run(email, env = {}) {
  const child = spawnSync(
    process.execPath,
    [
      "--experimental-vm-modules",
      "--input-type=module",
      "--eval",
      `await (${fixture})()`,
      "--",
      JSON.stringify({ generator: generator.href, parserPath, email }),
    ],
    { env, encoding: "utf8", timeout: 10_000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}

for (const [name, email, env] of [
  ["plain address", "demo@example.invalid", {}],
  ["literal hash", "demo#team@example.invalid", {}],
  ["quote and hash", "demo'#team@example.invalid", {}],
  ["literal dollar", "demo#${tag}@example.invalid", { tag: "sentinel" }],
]) {
  test(`local setup preserves ${name}`, () => {
    assert.deepEqual(run(email, env), {
      status: 0,
      calls: [
        ...Array(5).fill("lstat"),
        "random:24",
        "random:16",
        "scrypt",
        "random:32",
        "open",
        "writeFile",
        "sync",
        "close",
      ],
      correctEmail: true,
      correctHash: true,
      privateOpen: true,
    });
  });
}

test("an unrepresentable address rejects before filesystem or crypto", () => {
  assert.deepEqual(run("review#'`\"@example.invalid"), { status: 1, calls: [] });
});
