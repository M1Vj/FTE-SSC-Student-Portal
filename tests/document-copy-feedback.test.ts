import { readFileSync } from "node:fs";
import { transpileModule } from "typescript";
import { expect, it, vi } from "vitest";

const source = readFileSync(
  new URL("../src/components/public/document-viewer-dialog.tsx", import.meta.url),
  "utf8",
);
function copyHarness(onCopyLink: () => unknown, pending = false) {
  const start = source.indexOf("const copy = async () =>");
  const end = source.indexOf("  return (", start);
  const setCopied = vi.fn();
  const setCopyError = vi.fn();
  const setPending = vi.fn();
  const copy = new Function(
    "onCopyLink",
    "pending",
    "pendingRef",
    "setCopied",
    "setCopyError",
    "setPending",
    transpileModule(source.slice(start, end) + "return copy;", {}).outputText,
  )(onCopyLink, pending, { current: pending }, setCopied, setCopyError, setPending);
  return { copy, setCopied, setCopyError, setPending };
}
it.each([false, "throw"])("exposes failed copy %s inside the dialog", async (failure) => {
  const h = copyHarness(async () => {
    if (failure === "throw") throw new Error("clipboard unavailable");
    return false;
  });
  await h.copy();
  expect(h.setCopyError.mock.calls).toEqual([[false], [true]]);
  expect(h.setCopied).toHaveBeenLastCalledWith(false);
  expect(h.setPending).toHaveBeenLastCalledWith(false);
});
it.each([true, undefined])("clears old failures and reports success %s", async (result) => {
  const h = copyHarness(async () => result);
  await h.copy();
  expect(h.setCopyError).toHaveBeenLastCalledWith(false);
  expect(h.setCopied).toHaveBeenLastCalledWith(true);
});
it("preserves in-flight guard", async () => {
  const cb = vi.fn();
  const h = copyHarness(cb, true);
  await h.copy();
  expect(cb).not.toHaveBeenCalled();
});
it("keeps the failure live region mounted in the modal with visible recovery text", () => {
  expect(source).toMatch(/<p\s+role="status"\s+aria-live="polite"\s+aria-atomic="true"/);
  expect(source).toContain('className={copyError ? "document-viewer-copy-error" : "sr-only"}');
  expect(source).toContain("Could not copy the link. Please try again.");
});
