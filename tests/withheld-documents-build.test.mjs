import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { assertNoWithheldDocuments, inventory } from "../scripts/assert-no-withheld-documents.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
function sandbox(fn) {
  const directory = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), "withheld-document-test-")),
  );
  try {
    fn(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}
function write(directory, name, bytes = "synthetic test marker, not a PDF") {
  const target = path.join(directory, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes);
}

const functionsPath = ".next/output/functions";
function withBuildOutput(output, fn) {
  const previous = process.env.NEXT_DIST_DIR;
  process.env.NEXT_DIST_DIR = output;
  try {
    fn();
  } finally {
    if (previous === undefined) delete process.env.NEXT_DIST_DIR;
    else process.env.NEXT_DIST_DIR = previous;
  }
}
function alias(directory, name, target) {
  const filename = path.join(directory, name);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.symlinkSync(target, filename);
}

test("accepts Vercel RSC and segment function aliases and inspects every target", () => {
  sandbox((directory) => {
    write(directory, `${functionsPath}/_global-error.func/index.js`);
    write(directory, `${functionsPath}/publication/term/projects.func/index.js`);
    for (const segment of ["__PAGE__", "_full", "_tree"]) {
      alias(
        directory,
        `${functionsPath}/_global-error.segments/${segment}.segment.rsc.func`,
        "../_global-error.func",
      );
    }
    alias(
      directory,
      `${functionsPath}/publication/term/projects.segments/_full.segment.rsc.func`,
      "../projects.func",
    );
    const result = assertNoWithheldDocuments(directory);
    assert.equal(result.followedFunctionAliases, 4);
    assert.equal(result.examinedFiles, 6);
  });
});

test("accepts repeated internal aliases and alias chains without skipping target inspection", () => {
  sandbox((directory) => {
    write(directory, `${functionsPath}/actual.func/index.js`);
    alias(directory, `${functionsPath}/chain.func`, "actual.func");
    alias(directory, `${functionsPath}/first.rsc.func`, "chain.func");
    alias(directory, `${functionsPath}/second.rsc.func`, "actual.func");
    const result = assertNoWithheldDocuments(directory);
    assert.equal(result.followedFunctionAliases, 3);
    assert.equal(result.examinedFiles, 4);
  });
});

test("accepts confined function aliases in a private custom build directory", () => {
  sandbox((directory) =>
    withBuildOutput(".next/review", () => {
      write(directory, ".next/review/output/functions/actual.func/index.js");
      alias(directory, ".next/review/output/functions/alias.func", "actual.func");
      assert.equal(assertNoWithheldDocuments(directory).followedFunctionAliases, 1);
    }),
  );
});

for (const output of [
  "public/build",
  ".next/static/build",
  ".next/output/static/build",
  ".vercel/output/static/build",
  "out/build",
  "node_modules/build",
  "../outside-build",
]) {
  test(`rejects nonprivate custom build output ${output} before an alias exemption`, () => {
    sandbox((directory) =>
      withBuildOutput(output, () => {
        // Deliberately present an otherwise legitimate alias in the public tree.
        if (!output.startsWith("..")) {
          write(directory, `${output}/output/functions/actual.func/index.js`);
          alias(directory, `${output}/output/functions/alias.func`, "actual.func");
        }
        assert.throws(() => assertNoWithheldDocuments(directory), /private directory inside/);
        const result = spawnSync(
          process.execPath,
          [path.join(root, "scripts/assert-no-withheld-documents.mjs")],
          {
            cwd: directory,
            encoding: "utf8",
            env: { PATH: process.env.PATH, NEXT_DIST_DIR: output },
          },
        );
        assert.equal(result.status, 1);
        assert.match(result.stderr, /private directory inside/);
      }),
    );
  });
}

test("inspects synthetic denied-byte fingerprints through every logical function alias", () => {
  sandbox((directory) => {
    const bytes = Buffer.from("synthetic denied-byte fingerprint; not a PDF");
    const assets = [
      {
        urlPath: "/documents/synthetic-only.pdf",
        size: bytes.length,
        gitBlob: createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
      },
    ];
    write(directory, `${functionsPath}/actual.func/hidden.dat`, bytes);
    alias(directory, `${functionsPath}/route.rsc.func`, "actual.func");
    assert.throws(
      () => assertNoWithheldDocuments(directory, assets),
      (error) => {
        assert.match(error.message, /actual\.func\/hidden\.dat: reviewed document bytes found/);
        assert.match(error.message, /route\.rsc\.func\/hidden\.dat: reviewed document bytes found/);
        return true;
      },
    );
  });
});

test("checks reviewed paths under both physical and logical function directories", () => {
  sandbox((directory) => {
    write(directory, `${functionsPath}/actual.func/documents/%4fR-2026-041.pdf`);
    alias(directory, `${functionsPath}/route.rsc.func`, "actual.func");
    assert.throws(
      () => assertNoWithheldDocuments(directory),
      (error) => {
        assert.match(
          error.message,
          /actual\.func\/documents\/%4fR-2026-041.pdf: reviewed document path/,
        );
        assert.match(
          error.message,
          /route\.rsc\.func\/documents\/%4fR-2026-041.pdf: reviewed document path/,
        );
        return true;
      },
    );
  });
});

for (const location of ["public", ".next/static", ".next/output/static", ".vercel/output/static"]) {
  test(`rejects function-shaped links in ${location}`, () => {
    sandbox((directory) => {
      write(directory, `${functionsPath}/actual.func/index.js`);
      alias(
        directory,
        `${location}/alias.func`,
        path.join(directory, functionsPath, "actual.func"),
      );
      assert.throws(() => assertNoWithheldDocuments(directory), /uninspected symbolic link/);
    });
  });
}

for (const target of [
  ".next/output/functions-sibling/actual.func",
  ".next/output/static/actual.func",
  "public/actual.func",
  "node_modules/actual.func",
]) {
  test(`rejects an internal function alias escaping to ${target}`, () => {
    sandbox((directory) => {
      write(directory, `${target}/index.js`);
      alias(directory, `${functionsPath}/alias.func`, path.join(directory, target));
      assert.throws(() => assertNoWithheldDocuments(directory), /escapes its output tree/);
    });
  });
}

test("rejects outside hops even when another link would return to an internal function", () => {
  sandbox((directory) =>
    sandbox((outside) => {
      write(directory, `${functionsPath}/actual.func/index.js`);
      alias(outside, "return.func", path.join(directory, functionsPath, "actual.func"));
      alias(directory, `${functionsPath}/alias.func`, path.join(outside, "return.func"));
      assert.throws(() => assertNoWithheldDocuments(directory), /escapes its output tree/);
    }),
  );
});

test("rejects escaped intermediate parent aliases before inspecting outside descendants", () => {
  sandbox((directory) =>
    sandbox((outside) => {
      write(outside, "target.func/index.js");
      alias(directory, `${functionsPath}/parent.func`, outside);
      alias(directory, `${functionsPath}/alias.func`, "parent.func/target.func");
      assert.throws(() => assertNoWithheldDocuments(directory), /escapes its output tree/);
    }),
  );
});

test("rejects symlink followed by dot-dot escape instead of inspecting a lexical decoy", () => {
  sandbox((directory) => {
    const outside = path.join(path.dirname(directory), `${path.basename(directory)}-outside.func`);
    const outsideName = path.basename(outside);
    try {
      fs.mkdirSync(outside);
      write(outside, "outside-marker.js");
      write(directory, `${functionsPath}/target.func/inside-marker.js`);
      write(directory, `${functionsPath}/${outsideName}/lexical-decoy.js`);
      alias(directory, `${functionsPath}/a/b/c/d/pivot.func`, "../../../../target.func");
      alias(
        directory,
        `${functionsPath}/route.func`,
        `a/b/c/d/pivot.func/../../../../../${outsideName}`,
      );
      assert.equal(
        fs.realpathSync.native(path.join(directory, functionsPath, "route.func")),
        outside,
      );
      assert.throws(() => assertNoWithheldDocuments(directory), /escapes its output tree/);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

test("follows internal symlink then dot-dot using actual filesystem semantics", () => {
  sandbox((directory) => {
    write(directory, `${functionsPath}/actual.func/index.js`);
    write(directory, `${functionsPath}/nested/target.func/index.js`);
    alias(directory, `${functionsPath}/pivot.func`, "nested/target.func");
    alias(directory, `${functionsPath}/route.func`, "pivot.func/../../actual.func");
    assert.equal(
      fs.realpathSync.native(path.join(directory, functionsPath, "route.func")),
      path.join(directory, functionsPath, "actual.func"),
    );
    assert.doesNotThrow(() => assertNoWithheldDocuments(directory));
  });
});

for (const targetKind of ["plain-directory", "file.func", "missing.func"]) {
  test(`rejects a function alias targeting ${targetKind}`, () => {
    sandbox((directory) => {
      if (targetKind === "plain-directory")
        write(directory, `${functionsPath}/${targetKind}/index.js`);
      if (targetKind === "file.func") write(directory, `${functionsPath}/${targetKind}`);
      alias(directory, `${functionsPath}/alias.func`, targetKind);
      assert.throws(() => assertNoWithheldDocuments(directory), /invalid function alias/);
    });
  });
}

test("rejects cyclic alias chains without hanging", () => {
  sandbox((directory) => {
    alias(directory, `${functionsPath}/first.func`, "second.func");
    alias(directory, `${functionsPath}/second.func`, "first.func");
    assert.throws(() => assertNoWithheldDocuments(directory), /function alias cycle/);
  });
});

test("rejects recursive function directory aliases without a global-visited bypass", () => {
  sandbox((directory) => {
    write(directory, `${functionsPath}/actual.func/index.js`);
    alias(directory, `${functionsPath}/actual.func/loop.func`, ".");
    alias(directory, `${functionsPath}/route.func`, "actual.func");
    assert.throws(() => assertNoWithheldDocuments(directory), /function directory cycle/);
  });
});

test("rejects arbitrary nested links in an otherwise allowed function target", () => {
  sandbox((directory) => {
    write(directory, `${functionsPath}/actual.func/index.js`);
    alias(directory, `${functionsPath}/actual.func/asset.js`, path.join(directory, "node_modules"));
    alias(directory, `${functionsPath}/route.func`, "actual.func");
    assert.throws(() => assertNoWithheldDocuments(directory), /uninspected symbolic link/);
  });
});

for (const location of [".next", ".next/output", functionsPath]) {
  test(`rejects a symlinked function-output ancestor ${location}`, () => {
    sandbox((directory) =>
      sandbox((outside) => {
        write(outside, "actual.func/index.js");
        alias(directory, location, outside);
        assert.throws(() => assertNoWithheldDocuments(directory), /uninspected symbolic link/);
      }),
    );
  });
}

test("exact 90 reviewed public paths are absent from source and output", () => {
  assert.equal(inventory.files.length, 90);
  assert.equal(new Set(inventory.files.map((file) => file.path)).size, 90);
  assertNoWithheldDocuments(root);
});

test("every reviewed path fails closed even with different, harmless contents", () => {
  for (const file of inventory.files) {
    sandbox((directory) => {
      write(directory, file.path);
      assert.throws(() => assertNoWithheldDocuments(directory), /reviewed document path/);
    });
  }
});

test("case and encoded paths in build output fail closed", () => {
  for (const name of [
    ".next/standalone/public/documents/or-2026-041.PDF",
    ".vercel/output/static/documents/%4fR-2026-041.pdf",
    "custom-build/documents/OR-2026-041.pdf",
    "public/node_modules/documents/OR-2026-041.pdf",
    "public/.git/documents/OR-2026-041.pdf",
  ]) {
    sandbox((directory) => {
      write(directory, name);
      assert.throws(() => assertNoWithheldDocuments(directory), /reviewed document path/);
    });
  }
});

test("renamed bytes fail in both source and build output, using synthetic content only", () => {
  const bytes = Buffer.from("synthetic fingerprint probe, not a withheld document");
  const assets = [
    {
      urlPath: "/documents/synthetic-only.pdf",
      size: bytes.length,
      gitBlob: createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
    },
  ];
  for (const name of ["public/renamed.dat", "src/renamed.dat", ".next/static/renamed.dat"]) {
    sandbox((directory) => {
      write(directory, name, bytes);
      assert.throws(() => assertNoWithheldDocuments(directory, assets), /reviewed document bytes/);
    });
  }
});

test("unrelated PDFs and unknown nonpublic concept-note paths are preserved", () => {
  sandbox((directory) => {
    write(directory, "public/documents/approved-future-document.pdf");
    write(directory, "provenance/FTE-SSC-TRANSPARENCY-BOARD-CONCEPT-NOTE.pdf");
    write(
      directory,
      "prototype/figma-make-v18/src/imports/FTE-SSC_TRANSPARENCY_BOARD_CONCEPT_NOTE.pdf",
    );
    assert.doesNotThrow(() => assertNoWithheldDocuments(directory));
  });
});

test("symlinked source or output cannot bypass inspection", () => {
  sandbox((directory) => {
    fs.symlinkSync(os.tmpdir(), path.join(directory, "uninspected-assets"));
    assert.throws(() => assertNoWithheldDocuments(directory), /uninspected symbolic link/);
  });
});

test("permits only private build dependency links confined to installed packages", () => {
  sandbox((directory) => {
    const dependency = path.join(directory, "node_modules", "synthetic-package");
    fs.mkdirSync(dependency, { recursive: true });
    fs.mkdirSync(path.join(directory, ".next", "node_modules"), { recursive: true });
    fs.symlinkSync(dependency, path.join(directory, ".next/node_modules/package-link"));
    assert.doesNotThrow(() => assertNoWithheldDocuments(directory));
    fs.mkdirSync(path.join(directory, "public"));
    fs.symlinkSync(dependency, path.join(directory, "public/package-link"));
    assert.throws(() => assertNoWithheldDocuments(directory), /uninspected symbolic link/);
  });
});

test("private dependency-link confinement uses native symlink and dot-dot semantics too", () => {
  sandbox((directory) => {
    const outside = path.join(path.dirname(directory), `${path.basename(directory)}-outside`);
    const outsideName = path.basename(outside);
    try {
      fs.mkdirSync(outside);
      write(directory, "node_modules/target/index.js");
      write(directory, `node_modules/a/b/${outsideName}/decoy.js`);
      alias(directory, "node_modules/a/b/c/d/pivot", "../../../../target");
      const filename = ".next/node_modules/package-link";
      alias(directory, filename, `${directory}/node_modules/a/b/c/d/pivot/../../../${outsideName}`);
      assert.equal(fs.realpathSync.native(path.join(directory, filename)), outside);
      assert.throws(() => assertNoWithheldDocuments(directory), /uninspected symbolic link/);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

test("build gate runs before Next and again afterward; it fails before env validation", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const gate = "node scripts/assert-no-withheld-documents.mjs";
  assert.equal(
    pkg.scripts.build,
    `${gate} && node scripts/validate-env.mjs && next build && ${gate}`,
  );
  sandbox((directory) => {
    write(directory, inventory.files[0].path);
    const result = spawnSync(
      process.execPath,
      [path.join(root, "scripts/assert-no-withheld-documents.mjs")],
      {
        cwd: directory,
        encoding: "utf8",
        env: { PATH: process.env.PATH },
      },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /reviewed document path/);
    assert.doesNotMatch(result.stderr, /missing:|%PDF-/);
  });
});

test("generator stops before loading fixtures or creating documents", () => {
  sandbox((directory) => {
    const result = spawnSync(
      process.execPath,
      [path.join(root, "scripts/generate-mock-documents.mjs")],
      {
        cwd: directory,
        encoding: "utf8",
        env: { PATH: process.env.PATH },
      },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /generation is disabled/);
    assert.deepEqual(fs.readdirSync(directory), []);
  });
});
