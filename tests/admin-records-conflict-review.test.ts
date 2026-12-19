import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Exercise the real UI transition with a stale draft, without a dev-server
// write or replacing the shared working tree for the preimage check.
it("keeps the conflict and Reload action when returning from editing to review", () => {
  const path =
    process.env.REC_CONFLICT_PREIMAGE ?? "src/components/admin/records/record-detail-dialog.tsx";
  const source = readFileSync(path, "utf8");
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let handler: ts.FunctionDeclaration | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === "enterCorrectionReview")
      handler = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  expect(handler).toBeDefined();
  const code = ts.transpileModule(handler!.getText(ast), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const setCorrectError = vi.fn();
  const setCorrectConflict = vi.fn();
  const setCorrectStage = vi.fn();
  const run = new Function(
    "correctDraft",
    "correctPending",
    "types",
    "validateRecordForm",
    "setCorrectFieldErrors",
    "setCorrectError",
    "setCorrectConflict",
    "setCorrectStage",
    "correctConflict",
    `${code}; return enterCorrectionReview();`,
  );
  run(
    { title: "A corrected title", type: "Minutes", docDate: "2026-10-03" },
    false,
    ["Minutes"],
    () => ({}),
    vi.fn(),
    setCorrectError,
    setCorrectConflict,
    setCorrectStage,
    true,
  );
  expect(setCorrectStage).toHaveBeenCalledWith("review");
  expect(setCorrectConflict).not.toHaveBeenCalledWith(false);
  expect(setCorrectError).not.toHaveBeenCalledWith(undefined);
});
