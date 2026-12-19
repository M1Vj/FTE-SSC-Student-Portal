import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
const stubs = {
  "server-only": "export {};",
  "@/lib/supabase/env": "export const getSupabaseEnv=()=>null;",
  "@/lib/supabase/service-role": "export const readServiceRoleKey=()=>null;",
};

export function resolve(specifier, context, next) {
  if (specifier in stubs) return { url: "race-stub:" + specifier, shortCircuit: true };
  const target = specifier.startsWith("@/")
    ? path.join(root, "src", specifier.slice(2))
    : specifier.startsWith(".") && context.parentURL?.startsWith("file:")
      ? path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
      : null;
  if (target?.startsWith(root + "/"))
    return {
      url: pathToFileURL(target.endsWith(".ts") ? target : target + ".ts").href,
      shortCircuit: true,
    };
  return next(specifier, context);
}

export function load(url, context, next) {
  if (url.startsWith("race-stub:"))
    return { format: "module", source: stubs[url.slice(10)], shortCircuit: true };
  if (url.startsWith(pathToFileURL(root + "/").href) && url.endsWith(".ts"))
    return {
      format: "module",
      shortCircuit: true,
      source: ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText,
    };
  return next(url, context);
}
