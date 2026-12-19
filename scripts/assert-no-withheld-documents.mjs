import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const inventory = JSON.parse(
  fs.readFileSync(new URL("../src/domain/withheld-document-assets.json", import.meta.url), "utf8"),
);

function privateBuildOutput(root) {
  const output = path.resolve(root, process.env.NEXT_DIST_DIR?.trim() || ".next");
  const relative = path.relative(root, output);
  const parts = relative.split(path.sep);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(".." + path.sep) ||
    path.isAbsolute(relative) ||
    parts[0] === "out" ||
    parts.some((part) => [".git", "node_modules", "public", "static"].includes(part.toLowerCase()))
  ) {
    throw new Error(
      "Build output must stay in a private directory inside the inspected source tree.",
    );
  }
  return output;
}

/** Read-only gate. Never delete, replace, regenerate, or print document bytes. */
export function assertNoWithheldDocuments(root = process.cwd(), assets = inventory.files) {
  root = fs.realpathSync.native(root);
  const paths = new Set(assets.map((file) => file.urlPath.toLowerCase()));
  const hashes = new Set(assets.map((file) => file.gitBlob));
  const sizes = new Set(assets.map((file) => file.size));
  const failures = [];
  let examinedFiles = 0;
  let followedFunctionAliases = 0;
  const output = privateBuildOutput(root);
  const dependencyLinks = path.join(output, "node_modules") + path.sep;
  const installedDependencies = path.join(path.resolve(root), "node_modules") + path.sep;
  const functionsRoot = path.join(output, "output", "functions");
  const activeDirectories = new Set();

  function insideFunctions(filename) {
    return filename.startsWith(functionsRoot + path.sep);
  }

  function resolveFunctionAlias(filename) {
    let remaining = path.relative(functionsRoot, filename).split(path.sep);
    let resolved = functionsRoot;
    const links = new Set();
    // Inspect every hop, not only realpath's final destination: an intermediate
    // link outside this function tree must not become an allowed return path.
    while (remaining.length) {
      const component = remaining.shift();
      if (!component || component === ".") continue;
      if (component === "..") {
        resolved = path.dirname(resolved);
        if (resolved !== functionsRoot && !insideFunctions(resolved)) {
          throw new Error("function alias escapes its output tree");
        }
        continue;
      }
      const candidate = path.join(resolved, component);
      const stat = fs.lstatSync(candidate);
      if (!stat.isSymbolicLink()) {
        resolved = candidate;
        continue;
      }
      if (!insideFunctions(candidate) || !candidate.endsWith(".func")) {
        throw new Error("unsupported link in function alias chain");
      }
      if (links.has(candidate) || links.size >= 40) throw new Error("function alias cycle");
      links.add(candidate);
      const target = fs.readlinkSync(candidate);
      // Do not path.resolve a link spelling: '..' after a symlink component
      // applies to that component's target, not its lexical source directory.
      if (path.isAbsolute(target)) {
        if (!insideFunctions(target)) throw new Error("function alias escapes its output tree");
        remaining = [...target.slice(functionsRoot.length + 1).split(path.sep), ...remaining];
        resolved = functionsRoot;
      } else {
        remaining = [...target.split(path.sep), ...remaining];
        resolved = path.dirname(candidate);
      }
    }
    const canonical = fs.realpathSync.native(filename);
    if (canonical !== resolved || !insideFunctions(canonical)) {
      throw new Error("function alias canonical target is not confined");
    }
    if (!resolved.endsWith(".func") || !fs.lstatSync(resolved).isDirectory()) {
      throw new Error("function alias must target a function directory");
    }
    return resolved;
  }

  function checkPath(filename) {
    const relative = path.relative(root, filename).split(path.sep).join("/");
    let normalized = `/${relative}`.toLowerCase();
    try {
      for (let depth = 0; depth < relative.length; depth++) {
        const decoded = decodeURIComponent(normalized);
        if (decoded === normalized) break;
        normalized = decoded;
      }
    } catch {
      // A malformed filename cannot become an approved asset.
    }
    normalized = normalized.replace(/\\/g, "/").toLowerCase();
    if ([...paths].some((urlPath) => normalized.endsWith(urlPath))) {
      failures.push(`${relative}: reviewed document path must remain absent`);
    }
    return relative;
  }

  function visit(directory, logicalDirectory = directory) {
    if (activeDirectories.has(directory)) {
      failures.push(`${path.relative(root, logicalDirectory)}: function directory cycle`);
      return;
    }
    activeDirectories.add(directory);
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      // Git history is deliberately retained; dependencies are not application source.
      if (directory === root && (entry.name === ".git" || entry.name === "node_modules")) continue;
      const filename = path.join(directory, entry.name);
      const logicalName = path.join(logicalDirectory, entry.name);
      const relative = checkPath(logicalName);
      if (logicalName !== filename) checkPath(filename);
      const stat = fs.lstatSync(filename);
      if (stat.isFile()) examinedFiles++;
      // A link could introduce bytes outside the source/artifact we inspected.
      if (stat.isSymbolicLink()) {
        // Vercel's adapter emits .func aliases for RSC/segment routes. Follow
        // only aliases inside this exact private function output tree, and
        // inspect their target contents under both physical and logical names.
        if (insideFunctions(filename) && filename.endsWith(".func")) {
          try {
            const target = resolveFunctionAlias(filename);
            checkPath(target);
            followedFunctionAliases++;
            visit(target, logicalName);
          } catch (error) {
            failures.push(`${relative}: invalid function alias (${error.code || error.message})`);
          }
          continue;
        }
        // Next emits external-package links (for example pg) in its private
        // build node_modules. Only references into installed dependencies are
        // permitted here, never links in public/static directories or outside root.
        if (filename.startsWith(dependencyLinks)) {
          const target = fs.realpathSync.native(filename);
          if (target.startsWith(installedDependencies)) continue;
        }
        failures.push(`${relative}: uninspected symbolic link`);
        continue;
      }
      if (stat.isDirectory()) visit(filename, logicalName);
      else if (stat.isFile() && sizes.has(stat.size)) {
        const bytes = fs.readFileSync(filename);
        const hash = createHash("sha1")
          .update(`blob ${bytes.length}\0`)
          .update(bytes)
          .digest("hex");
        if (hashes.has(hash)) failures.push(`${relative}: reviewed document bytes found`);
      }
    }
    activeDirectories.delete(directory);
  }

  visit(root);
  if (failures.length) throw new Error(`Withheld document check failed:\n${failures.join("\n")}`);
  return { examinedFiles, followedFunctionAliases };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const output = privateBuildOutput(fs.realpathSync.native(process.cwd()));
    const relative = path.relative(process.cwd(), output);
    const { examinedFiles, followedFunctionAliases } = assertNoWithheldDocuments();
    console.log(
      `Withheld document check passed: inventory=${inventory.files.length}; source=.; ` +
        `buildOutput=${relative} (${fs.existsSync(output) ? "present" : "absent"}); ` +
        `.vercel/output=${fs.existsSync(".vercel/output") ? "present" : "absent"}; ` +
        `examinedFiles=${examinedFiles}; inspectedFunctionAliases=${followedFunctionAliases}; ` +
        `scope=all local source/artifact files except root .git, node_modules and confined build dependency links.`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
