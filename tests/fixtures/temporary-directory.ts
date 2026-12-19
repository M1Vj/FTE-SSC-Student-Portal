import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function testTempPath(...segments: string[]): string {
  return join(tmpdir(), ...segments);
}

/** Own only the exact newly created directory, including when setup or teardown fails. */
export async function withTemporaryDirectory<T>(
  work: (directory: string) => T | Promise<T>,
): Promise<T> {
  const directory = mkdtempSync(testTempPath("fte-test-owned-"));
  try {
    return await work(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
