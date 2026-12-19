import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);

// Bundle real React/components from the checkout. Only Next navigation is stubbed,
// matching the isolated lifecycle tests; no owner's scratch scripts are required.
export async function buildKitRuntime() {
  const root = process.cwd();
  const output = resolve(root, "tmp/admin-loop/kit-runtime");
  await mkdir(output, { recursive: true });
  const source = (path) => JSON.stringify(resolve(root, path));
  await writeFile(
    resolve(output, "entry.mjs"),
    `import React from 'react';
import {createRoot} from 'react-dom/client';
import * as components from ${source("src/components/admin/ui/index.tsx")};
import {ErrorSummaryHandle} from ${source("src/components/admin/ui/states.tsx")};
window.kit={React,components:{...components,ErrorSummaryHandle,LegacyPagination:components.Pagination},render:node=>createRoot(document.getElementById('root')).render(node)};`,
  );
  await writeFile(
    resolve(output, "navigation.mjs"),
    `export const usePathname=()=>'/admin/ui-kit';
export const useSearchParams=()=>new URLSearchParams();
export const useRouter=()=>({push:()=>{},replace:()=>{},refresh:()=>{},prefetch:()=>{}});`,
  );
  await writeFile(
    resolve(output, "link.mjs"),
    `import React from 'react';
export default function Link({children,onNavigate,onClick,prefetch,replace,scroll,...props}) {
  return React.createElement('a',{...props,onClick:event=>{
    onClick?.(event);
    if(!event.defaultPrevented) onNavigate?.({preventDefault:()=>event.preventDefault()});
  }},children);
}`,
  );
  // Reuse Next's pinned webpack instead of adding a second build dependency.
  const { webpack } = require("next/dist/compiled/webpack/webpack");
  const compiler = webpack({
    mode: "development",
    target: "web",
    devtool: false,
    entry: resolve(output, "entry.mjs"),
    output: { path: output, filename: "runtime.js" },
    resolve: {
      extensions: [".tsx", ".ts", ".js", ".mjs"],
      modules: [resolve(root, "node_modules"), "node_modules"],
      alias: {
        "@": resolve(root, "src"),
        "next/navigation$": resolve(output, "navigation.mjs"),
        "next/link$": resolve(output, "link.mjs"),
      },
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          exclude: /node_modules/,
          use: resolve(root, "tests/e2e/helpers/kit-runtime-loader.mjs"),
        },
      ],
    },
  });
  await new Promise((resolveBuild, reject) => {
    compiler.run((error, stats) => {
      compiler.close((closeError) => {
        if (error || closeError) reject(error ?? closeError);
        else if (!stats || stats.hasErrors())
          reject(new Error(stats?.toString({ all: false, errors: true }) ?? "No bundle result"));
        else resolveBuild();
      });
    });
  });
  const css = await Promise.all(
    ["globals", "admin-foundation", "admin-kit", "admin-ui"].map((name) =>
      readFile(resolve(root, `styles/${name}.css`), "utf8"),
    ),
  );
  const path = resolve(output, "runtime.js");
  const bundle = await readFile(path, "utf8");
  await writeFile(
    path,
    `const style=document.createElement('style');style.textContent=${JSON.stringify(css.join("\n"))};document.head.append(style);\n${bundle}`,
  );
  return path;
}
