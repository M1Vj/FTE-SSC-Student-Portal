import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function buildDocumentActionsBundle(): Promise<string> {
  const require = createRequire(import.meta.url);
  const viteRequire = createRequire(require.resolve("vitest/package.json"));
  const { build } = await import(pathToFileURL(viteRequire.resolve("vite")).href);
  const result = await build({
    configFile: false,
    logLevel: "silent",
    esbuild: { jsxDev: false },
    define: { "process.env.NODE_ENV": JSON.stringify("production"), "process.env": "{}" },
    build: {
      write: false,
      lib: {
        entry: resolve("tests/e2e/helpers/document-actions-fixture.tsx"),
        name: "DocumentActionsFixture",
        formats: ["iife"],
      },
    },
    resolve: { alias: { "@": resolve("src") } },
  });
  const output = Array.isArray(result) ? result[0].output : result.output;
  const chunk = output.find((file: { type: string; code?: string }) => file.type === "chunk");
  if (!chunk?.code) throw new Error("Document actions fixture bundle was not generated.");
  return chunk.code;
}
