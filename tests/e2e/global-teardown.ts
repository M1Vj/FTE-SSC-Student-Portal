import { unlink } from "node:fs/promises";

export default async function globalTeardown() {
  const path = process.env.LOCAL_AUTH_TEST_RATE_STATE;
  if (path && process.env.LOCAL_AUTH_TEST_RATE_OWNED === "true") await unlink(path);
}
