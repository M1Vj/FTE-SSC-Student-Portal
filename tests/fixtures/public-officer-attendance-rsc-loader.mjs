import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = process.cwd();
const require = createRequire(pathToFileURL(path.join(root, "package.json")));
const ts = require("typescript");
const sourceRoot = pathToFileURL(path.join(root, "src") + path.sep).href;

export function resolve(specifier, context, next) {
  // Next's native CommonJS entry needs its extension outside the Next bundler.
  if (specifier.startsWith("next/"))
    return {
      url: pathToFileURL(require.resolve(specifier)).href,
      shortCircuit: true,
    };
  const target = specifier.startsWith("@/")
    ? path.join(root, "src", specifier.slice(2))
    : specifier.startsWith(".") && context.parentURL?.startsWith(sourceRoot)
      ? path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
      : null;
  if (target) {
    const found = [target, target + ".ts", target + ".tsx"].find((file) => existsSync(file));
    if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
  }
  return next(specifier, context);
}

export function load(url, context, next) {
  if (url.startsWith(sourceRoot) && /\.tsx?$/.test(url))
    return {
      format: "module",
      shortCircuit: true,
      source: ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
        fileName: fileURLToPath(url),
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      }).outputText,
    };
  return next(url, context);
}
