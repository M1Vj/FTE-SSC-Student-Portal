import { execFileSync, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function isMissingPython(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

const pythonProbe = spawnSync("python3", ["--version"], { cwd: repoRoot, encoding: "utf8" });
const pythonAvailable = !isMissingPython(pythonProbe.error);
if (pythonProbe.error && pythonAvailable) throw pythonProbe.error;

function cleanEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.ADMIN_KB_FAKE_CHANGED;
  env.PYTHONDONTWRITEBYTECODE = "1";
  return env;
}

function runPython(args: string[], fakeChanged?: string): SpawnSyncReturns<string> {
  const env: NodeJS.ProcessEnv = {
    ...cleanEnvironment(),
    ...(fakeChanged === undefined ? {} : { ADMIN_KB_FAKE_CHANGED: fakeChanged, NODE_ENV: "test" }),
  };
  return spawnSync("python3", args, {
    cwd: repoRoot,
    env,
    encoding: "utf8",
    timeout: 30_000,
  });
}

describe("Admin knowledge base CLI (tests skip with a clear reason when python3 is unavailable)", () => {
  it.skipIf(!pythonAvailable)("check exits successfully for a valid knowledge base", () => {
    const output = execFileSync("python3", ["docs/admin_kb", "check"], {
      cwd: repoRoot,
      env: cleanEnvironment(),
      encoding: "utf8",
    });

    expect(output).toContain("check passed:");
  });

  it.skipIf(!pythonAvailable)("drift passes when the changed-file list is empty", () => {
    const result = runPython(["docs/admin_kb", "drift"], "");

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("drift passed");
  });

  it.skipIf(!pythonAvailable)("label warnings fail the exit code only in strict mode", () => {
    const result = runPython(["docs/admin_kb", "drift", "--strict"], "");

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("WARN label not found in source");
    expect(result.stdout).toContain("drift failed:");
  });

  it.skipIf(!pythonAvailable)(
    "Git change discovery reads both sources when commands succeed",
    () => {
      const script = String.raw`
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace

module_path = Path.cwd() / "docs" / "admin_kb" / "__main__.py"
sys.path.insert(0, str(module_path.parent))
spec = importlib.util.spec_from_file_location("admin_kb_cli", module_path)
if spec is None or spec.loader is None:
    raise SystemExit("could not load the admin KB CLI")
kb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb)
calls = []
def successful_git(argv, **kwargs):
    calls.append(argv)
    output = "src/components/admin/ui/index.tsx\nREADME.md\n" if argv[1] == "diff" else "src/components/admin/ui/buttons.tsx\n"
    return SimpleNamespace(returncode=0, stdout=output, stderr="")
kb.subprocess.run = successful_git
kb.os.environ["ADMIN_KB_FAKE_CHANGED"] = "README.md"
kb.os.environ["NODE_ENV"] = "production"
outside_test = kb._working_tree_changed()
if outside_test != ["README.md", "src/components/admin/ui/buttons.tsx", "src/components/admin/ui/index.tsx"]:
    raise SystemExit(1)
del kb.os.environ["ADMIN_KB_FAKE_CHANGED"]
kb.os.environ["NODE_ENV"] = "test"
code, output = kb.drift_text()
print(output)
expected = [
    ["git", "diff", "--name-only", "HEAD"],
    ["git", "ls-files", "--others", "--exclude-standard"],
]
expected_line = "KB not updated for: src/components/admin/ui/buttons.tsx, src/components/admin/ui/index.tsx"
raise SystemExit(0 if code == 1 and calls == expected * 2 and expected_line in output else 1)
`;
      const result = runPython(["-c", script]);

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(
        "KB not updated for: src/components/admin/ui/buttons.tsx, src/components/admin/ui/index.tsx",
      );
    },
  );

  it.skipIf(!pythonAvailable)("drift fails closed when Git cannot enumerate changes", () => {
    const script = String.raw`
import importlib.util
import sys
from pathlib import Path

module_path = Path.cwd() / "docs" / "admin_kb" / "__main__.py"
sys.path.insert(0, str(module_path.parent))
spec = importlib.util.spec_from_file_location("admin_kb_cli", module_path)
if spec is None or spec.loader is None:
    raise SystemExit("could not load the admin KB CLI")
kb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb)
def fail_git(*args, **kwargs):
    raise OSError("synthetic Git failure")
kb.subprocess.run = fail_git
code, output = kb.drift_text()
print(output)
raise SystemExit(0 if code == 1 and "Git change discovery failed" in output else 1)
`;
    const result = spawnSync("python3", ["-c", script], {
      cwd: repoRoot,
      env: cleanEnvironment(),
      encoding: "utf8",
      timeout: 30_000,
    });

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Git change discovery failed");
  });

  it.skipIf(!pythonAvailable)(
    "drift fails closed on a nonzero Git exit even when stdout has paths",
    () => {
      const script = String.raw`
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace

module_path = Path.cwd() / "docs" / "admin_kb" / "__main__.py"
sys.path.insert(0, str(module_path.parent))
spec = importlib.util.spec_from_file_location("admin_kb_cli", module_path)
if spec is None or spec.loader is None:
    raise SystemExit("could not load the admin KB CLI")
kb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb)
def fail_git(*args, **kwargs):
    return SimpleNamespace(returncode=128, stdout="src/components/admin/ui/index.tsx\n", stderr="synthetic Git error")
kb.subprocess.run = fail_git
code, output = kb.drift_text()
print(output)
expected = "Git change discovery failed while running git diff --name-only HEAD"
raise SystemExit(0 if code == 1 and expected in output and "synthetic Git error" not in output else 1)
`;
      const result = runPython(["-c", script]);

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(
        "Git change discovery failed while running git diff --name-only HEAD",
      );
      expect(result.stdout).not.toContain("synthetic Git error");
    },
  );

  it.skipIf(!pythonAvailable)("drift rejects a value passed to the strict switch", () => {
    const result = runPython(["docs/admin_kb", "drift", "--strict", "false"], "");

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--strict does not take a value");
  });

  it.skipIf(!pythonAvailable)("drift rejects duplicate strict switches", () => {
    const result = runPython(["docs/admin_kb", "drift", "--strict", "false", "--strict"], "");

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--strict may only be provided once");
  });

  it.skipIf(!pythonAvailable)("drift reports an admin change without a KB update", () => {
    const changedFile = "src/components/admin/ui/index.tsx";
    const result = runPython(["docs/admin_kb", "drift"], changedFile);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`KB not updated for: ${changedFile}`);
  });

  it.skipIf(!pythonAvailable)("drift warns when an element label is absent from its source", () => {
    const script = String.raw`
import copy
import importlib.util
import sys
from pathlib import Path

module_path = Path.cwd() / "docs" / "admin_kb" / "__main__.py"
sys.path.insert(0, str(module_path.parent))
spec = importlib.util.spec_from_file_location("admin_kb_cli", module_path)
if spec is None or spec.loader is None:
    raise SystemExit("could not load the admin KB CLI")
kb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb)
app = copy.deepcopy(kb.ADMIN)
element = next(
    item
    for item, _ in kb.iter_elements(app)
    if item.source and len(item.label) > 2 and not item.label.startswith("(")
)
element.label = "Synthetic drift marker"
code, output = kb.drift_text(app)
print(output)
expected = f'WARN label not found in source {element.id} "Synthetic drift marker"'
raise SystemExit(0 if code == 0 and expected in output else 1)
`;
    const result = runPython(["-c", script], "");

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("WARN label not found in source");
    expect(result.stdout).toContain('"Synthetic drift marker"');
  });

  it.skipIf(!pythonAvailable)("drift warns when a source cannot be read", () => {
    const script = String.raw`
import copy
import importlib.util
import sys
from pathlib import Path

module_path = Path.cwd() / "docs" / "admin_kb" / "__main__.py"
sys.path.insert(0, str(module_path.parent))
spec = importlib.util.spec_from_file_location("admin_kb_cli", module_path)
if spec is None or spec.loader is None:
    raise SystemExit("could not load the admin KB CLI")
kb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb)
app = copy.deepcopy(kb.ADMIN)
element = next(item for item, _ in kb.iter_elements(app) if item.source)
target = (kb.ROOT / kb._source_path(element.source)).resolve()
original_read_text = Path.read_text
def unreadable(self, *args, **kwargs):
    if self.resolve() == target:
        raise OSError("synthetic read failure")
    return original_read_text(self, *args, **kwargs)
kb.Path.read_text = unreadable
kb.os.environ["ADMIN_KB_FAKE_CHANGED"] = ""
code, output = kb.drift_text(app)
print(output)
expected = f"WARN source unreadable {element.id}"
raise SystemExit(0 if code == 0 and expected in output else 1)
`;
    const result = runPython(["-c", script], "");

    expect(result.error).toBeUndefined();
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain("WARN source unreadable");
  });

  it.skipIf(!pythonAvailable)("drift fails when a referenced source is missing", () => {
    const script = String.raw`
import copy
import importlib.util
import sys
from pathlib import Path

module_path = Path.cwd() / "docs" / "admin_kb" / "__main__.py"
sys.path.insert(0, str(module_path.parent))
spec = importlib.util.spec_from_file_location("admin_kb_cli", module_path)
if spec is None or spec.loader is None:
    raise SystemExit("could not load the admin KB CLI")
kb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb)
app = copy.deepcopy(kb.ADMIN)
element = next(item for item, _ in kb.iter_elements(app) if item.source)
missing = "src/components/admin/__admin_kb_missing_source__.tsx"
element.source = missing
kb.os.environ["ADMIN_KB_FAKE_CHANGED"] = ""
code, output = kb.drift_text(app)
print(output)
expected = f"missing source {element.id} -> {missing}"
raise SystemExit(0 if code == 1 and expected in output else 1)
`;
    const result = runPython(["-c", script], "");

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("missing source");
  });

  it.skipIf(!pythonAvailable)(
    "drift reports an admin TSX file without a KB source reference",
    () => {
      const script = String.raw`
import copy
import importlib.util
import sys
from pathlib import Path

module_path = Path.cwd() / "docs" / "admin_kb" / "__main__.py"
sys.path.insert(0, str(module_path.parent))
spec = importlib.util.spec_from_file_location("admin_kb_cli", module_path)
if spec is None or spec.loader is None:
    raise SystemExit("could not load the admin KB CLI")
kb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb)
app = copy.deepcopy(kb.ADMIN)
target = "src/components/admin/ui/index.tsx"
for node, _ in kb.iter_nodes(app):
    if getattr(node, "source", "") == target:
        node.source = ""
kb.os.environ["ADMIN_KB_FAKE_CHANGED"] = ""
failures, _warnings = kb.drift_results(app)
print("\n".join(failures))
expected = f"unmapped file {target}"
raise SystemExit(0 if any(expected in line for line in failures) else 1)
`;
      const result = runPython(["-c", script], "");

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("unmapped file src/components/admin/ui/index.tsx");
    },
  );

  it.skipIf(!pythonAvailable)("check --drift runs both validation and drift checks", () => {
    const result = runPython(["docs/admin_kb", "check", "--drift"], "");

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("check passed:");
    expect(result.stdout).toContain("drift passed");
  });
});
