import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

const componentPath = resolve(process.cwd(), "src/components/public/fluid-background.tsx");

function effectBlock(sourceFile: ts.SourceFile): ts.Block {
  let found: ts.Block | undefined;
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "useEffect"
    ) {
      const callback = node.arguments[0];
      if (callback && ts.isArrowFunction(callback) && ts.isBlock(callback.body)) {
        found = callback.body;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (!found) throw new Error("FluidBackground effect was not found");
  return found;
}

function directVariable(block: ts.Block, name: string): ts.VariableDeclaration {
  for (const statement of block.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const declaration = statement.declarationList.declarations.find(
      (item) => ts.isIdentifier(item.name) && item.name.text === name,
    );
    if (declaration) return declaration;
  }
  throw new Error(`Expected ${name} state in FluidBackground effect`);
}

function directFunction(block: ts.Block, name: string): ts.FunctionDeclaration {
  const declaration = block.statements.find(
    (statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  if (!declaration || !ts.isFunctionDeclaration(declaration)) {
    throw new Error(`Expected ${name} function in FluidBackground effect`);
  }
  return declaration;
}

function initialResizeCall(block: ts.Block): ts.CallExpression {
  const statement = block.statements.find(
    (item) =>
      ts.isExpressionStatement(item) &&
      ts.isCallExpression(item.expression) &&
      ts.isIdentifier(item.expression.expression) &&
      item.expression.expression.text === "resize",
  );
  if (
    !statement ||
    !ts.isExpressionStatement(statement) ||
    !ts.isCallExpression(statement.expression)
  ) {
    throw new Error("Expected one initial resize call in FluidBackground effect");
  }
  return statement.expression;
}

describe("FluidBackground reduced-motion initialization", () => {
  it("initializes paint state and render dependencies before the first resize", () => {
    const source = readFileSync(componentPath, "utf8");
    const sourceFile = ts.createSourceFile(
      componentPath,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const effect = effectBlock(sourceFile);
    const resize = initialResizeCall(effect);
    const requiredEnd = Math.max(
      directVariable(effect, "S").end,
      directVariable(effect, "noise").end,
      directVariable(effect, "cx").end,
      directVariable(effect, "cy").end,
      directVariable(effect, "raf").end,
      directVariable(effect, "last").end,
      directVariable(effect, "hidden").end,
      directFunction(effect, "render").end,
      directFunction(effect, "paintStill").end,
      directFunction(effect, "frame").end,
    );

    expect(resize.getStart(sourceFile)).toBeGreaterThan(requiredEnd);
  });
});
