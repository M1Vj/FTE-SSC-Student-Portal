import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it, vi } from "vitest";

it("submits the version associated with the retained edit draft (#81)", () => {
  const source = readFileSync("src/components/admin/records/record-detail-dialog.tsx", "utf8");
  const ast = ts.createSourceFile(
    "record.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let handler: ts.FunctionDeclaration | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === "handleEditSubmit") handler = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  const code = ts.transpileModule(handler!.getText(ast), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const dispatch = vi.fn();
  const run = new Function(
    "record",
    "editDraft",
    "editPending",
    "editBusyRef",
    "validateRecordForm",
    "types",
    "editFileError",
    "setEditClientErrors",
    "recordVersion",
    "editVersion",
    "startTransition",
    "editDispatch",
    "event",
    `${code}; handleEditSubmit(event);`,
  );
  run(
    { id: "record-test" },
    { title: "Local title", type: "Minutes", docDate: "2026-10-04" },
    false,
    { current: false },
    () => ({}),
    [],
    "",
    vi.fn(),
    "2026-10-24T00:00:00Z",
    "2026-10-01T00:00:00Z",
    (f: () => void) => f(),
    dispatch,
    { preventDefault: vi.fn() },
  );
  const submitted = dispatch.mock.calls[0][0] as FormData;
  expect(submitted.get("expectedUpdatedAt")).toBe("2026-10-01T00:00:00Z");
});
