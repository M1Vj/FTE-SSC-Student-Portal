import { assertSandbox } from "./helpers/admin-login.mjs";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname } from "node:path";

export default async function globalSetup() {
  await assertSandbox();
  const path = process.env.LOCAL_AUTH_TEST_RATE_STATE;
  if (
    !path ||
    dirname(path) !== tmpdir() ||
    !/^fte-e2e-login-[0-9a-f-]{36}\.json$/.test(basename(path))
  )
    throw new Error("Browser login pacing state must use a disposable temporary file.");
  await writeFile(path, JSON.stringify({ lastAttempt: 0 }), { flag: "wx" });
  return async () => {
    await unlink(path);
  };
}
