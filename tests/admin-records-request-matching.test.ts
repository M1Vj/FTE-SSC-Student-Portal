import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";

function actualWaiter() {
  const path = process.env.REC_REQUEST_PREIMAGE ?? "tests/e2e/admin-records.spec.ts";
  const source = readFileSync(path, "utf8");
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let handler: ts.FunctionDeclaration | undefined;
  let classifier: ts.FunctionDeclaration | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === "recordsPost") handler = node;
    if (ts.isFunctionDeclaration(node) && node.name?.text === "isRecordMutationRequest")
      classifier = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  expect(handler).toBeDefined();
  const code = ts.transpileModule(`${classifier?.getText(ast) ?? ""}\n${handler!.getText(ast)}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function("expect", `${code}; return recordsPost;`)(expect);
}

function response(body: string) {
  return {
    ok: () => true,
    request: () => ({
      method: () => "POST",
      url: () => "http://localhost:3002/admin/records",
      postData: () => body,
      headers: () => ({
        "content-type": body.startsWith("[")
          ? "text/plain;charset=UTF-8"
          : "multipart/form-data; boundary=test",
      }),
    }),
    finished: vi.fn(async () => null),
  };
}

it("does not accept a History response as the unique reasoned archive write", async () => {
  const history = response('["record","REC-2026-001",50]');
  const archive = response('name="1_reason"\r\n\r\nUnique archive reason 20261003');
  const page = {
    waitForResponse: async (matches: (candidate: typeof archive) => boolean) =>
      [history, archive].find(matches),
  };
  expect(await actualWaiter()(page, "Unique archive reason 20261003")).toBe(archive);
  expect(archive.finished).not.toHaveBeenCalled();
});

it("ignores read-only History POSTs for ordinary FormData write waits", async () => {
  const history = response('["record","REC-2026-001",50]');
  const mutation = response('name="1_title"\r\n\r\nAn owned record');
  const page = {
    waitForResponse: async (matches: (candidate: typeof mutation) => boolean) =>
      [history, mutation].find(matches),
  };
  expect(await actualWaiter()(page)).toBe(mutation);
});

it("leaves action success to rendered assertions when a refresh never finishes the stream", async () => {
  const mutation = { ...response("write"), finished: vi.fn(() => new Promise(() => {})) };
  const page = { waitForResponse: async () => mutation };
  await expect(actualWaiter()(page)).resolves.toBe(mutation);
  expect(mutation.finished).not.toHaveBeenCalled();
});

it("rejects failed HTTP responses before waiting for the action's rendered result", async () => {
  const page = { waitForResponse: async () => ({ ...response("write"), ok: () => false }) };
  await expect(actualWaiter()(page)).rejects.toThrow();
});

function settingsHelper() {
  const path = process.env.REC_SETTINGS_PREIMAGE ?? "tests/e2e/admin-records.spec.ts";
  const ast = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const handler = ast.statements.find(
    (node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && node.name?.text === "setCorrectionsOff",
  );
  expect(handler).toBeDefined();
  const code = ts.transpileModule(handler!.getText(ast), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const control = {
    getAttribute: async () => "true",
    evaluate: async () => undefined,
  };
  const locatorExpect = (value: unknown) =>
    value === control
      ? { toBeAttached: async () => undefined, toHaveAttribute: async () => undefined }
      : expect(value);
  return {
    run: new Function("expect", `${code}; return setCorrectionsOff;`)(locatorExpect),
    control,
  };
}

it("rejects a failed settings response before relying on a disappeared form", async () => {
  const { run, control } = settingsHelper();
  const page = {
    url: () => "http://localhost:3002/admin/records",
    goto: async () => undefined,
    locator: () => control,
    waitForResponse: async () => ({ ok: () => false, finished: async () => null }),
  };
  await expect(run(page)).rejects.toThrow();
});

it("rejects an incomplete settings stream before asserting its rendered flag", async () => {
  const { run, control } = settingsHelper();
  const page = {
    url: () => "http://localhost:3002/admin/records",
    goto: async () => undefined,
    locator: () => control,
    waitForResponse: async () => ({
      ok: () => true,
      finished: async () => new Error("net::ERR_INCOMPLETE_CHUNKED_ENCODING"),
    }),
  };
  await expect(run(page)).rejects.toThrow("Settings response stream failed");
});
