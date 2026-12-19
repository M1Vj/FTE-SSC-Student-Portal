import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { withTemporaryDirectory } from "./fixtures/temporary-directory";

it("keeps the owned directory until asynchronous work and close finish, then returns its result", async () => {
  let directory = "";
  let finishClose!: () => void;
  const closing = new Promise<void>((resolve) => {
    finishClose = resolve;
  });
  const operation = withTemporaryDirectory(async (path) => {
    directory = path;
    writeFileSync(join(path, "fixture"), "synthetic");
    try {
      return 42;
    } finally {
      await closing;
    }
  });
  try {
    expect(existsSync(directory)).toBe(true);
    finishClose();
    await expect(operation).resolves.toBe(42);
    expect(existsSync(directory)).toBe(false);
  } finally {
    finishClose();
    await operation.catch(() => {});
  }
});

it("removes the directory after a constructor-like synchronous throw", async () => {
  let directory = "";
  const failure = Error("Synthetic constructor failure");
  await expect(
    withTemporaryDirectory((path) => {
      directory = path;
      writeFileSync(join(path, "partial"), "synthetic");
      throw failure;
    }),
  ).rejects.toBe(failure);
  expect(existsSync(directory)).toBe(false);
});

it("removes the directory after a rejected body and completed resource close", async () => {
  let directory = "";
  const failure = Error("Synthetic assertion failure");
  const close = vi.fn(async () => {});
  await expect(
    withTemporaryDirectory(async (path) => {
      directory = path;
      try {
        await Promise.reject(failure);
      } finally {
        await close();
      }
    }),
  ).rejects.toBe(failure);
  expect(close).toHaveBeenCalledTimes(1);
  expect(existsSync(directory)).toBe(false);
});

it.each([false, true])(
  "removes the directory when close rejects; body failure=%s",
  async (bodyFails) => {
    let directory = "";
    const closingFailure = Error("Synthetic close failure");
    await expect(
      withTemporaryDirectory(async (path) => {
        directory = path;
        try {
          if (bodyFails) throw Error("Synthetic body failure");
          return "done";
        } finally {
          await Promise.reject(closingFailure);
        }
      }),
    ).rejects.toBe(closingFailure);
    expect(existsSync(directory)).toBe(false);
  },
);

it("removes only its own directory while another owned operation remains active", async () => {
  let first = "",
    second = "";
  let releaseFirst!: () => void, releaseSecond!: () => void;
  const firstWait = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const secondWait = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  const firstOperation = withTemporaryDirectory(async (path) => {
    first = path;
    await firstWait;
  });
  const secondOperation = withTemporaryDirectory(async (path) => {
    second = path;
    writeFileSync(join(path, "keep"), "still in use");
    await secondWait;
  });
  try {
    expect(first).not.toBe(second);
    releaseFirst();
    await firstOperation;
    expect(existsSync(first)).toBe(false);
    expect(readFileSync(join(second, "keep"), "utf8")).toBe("still in use");
    releaseSecond();
    await secondOperation;
    expect(existsSync(second)).toBe(false);
  } finally {
    releaseFirst();
    releaseSecond();
    await Promise.allSettled([firstOperation, secondOperation]);
  }
});

it("does not follow a fixture symlink into another owned directory during removal", async () => {
  await withTemporaryDirectory(async (neighbor) => {
    writeFileSync(join(neighbor, "keep"), "neighbor data");
    let removed = "";
    await withTemporaryDirectory((directory) => {
      removed = directory;
      symlinkSync(neighbor, join(directory, "reference"), "junction");
    });
    expect(existsSync(removed)).toBe(false);
    expect(readFileSync(join(neighbor, "keep"), "utf8")).toBe("neighbor data");
  });
});
