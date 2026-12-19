import { readFileSync } from "node:fs";
import { transpileModule } from "typescript";
import { expect, it, vi } from "vitest";
import * as library from "../src/components/public/documents-library";

// Execute the actual hook callback with only browser/React callback boundaries
// substituted. Browser integration separately checks modal and history behavior.
function copyCallback(href: string, reject = false, unavailable = false) {
  const source = readFileSync(
    new URL("../src/components/public/documents-library.tsx", import.meta.url),
    "utf8",
  );
  const start = source.indexOf("const copyDocumentLink = useCallback(");
  const end = source.indexOf("const syncFromHash =", start);
  const js = transpileModule(
    source.slice(start, end) + "\nreturn copyDocumentLink;",
    {},
  ).outputText;
  const location = new URL(href);
  const history = {
    state: { retained: true },
    replaceState: vi.fn((_: unknown, __: string, url: string) => {
      location.href = new URL(url, location).href;
    }),
  };
  const writeText = vi.fn(async (text: string) => {
    expect(text).toMatch(/^http:\/\/localhost:3002\//);
    if (reject) throw new Error("synthetic rejection");
  });
  const showToast = vi.fn();
  const builder = (library as unknown as Record<string, unknown>).documentShareUrl;
  const callback = new Function(
    "window",
    "navigator",
    "showToast",
    "term",
    "useCallback",
    "documentShareUrl",
    "copyContextVersionRef",
    js,
  )(
    { location, history },
    { clipboard: unavailable ? undefined : { writeText } },
    showToast,
    { slug: "ay-2026-2027-first-semester" },
    (fn: unknown) => fn,
    builder,
    { current: 0 },
  ) as (item: { prefix: string; id: string }) => Promise<boolean>;
  return { callback, location, history, writeText, showToast };
}
it.each([
  "http://localhost:3002/#documents",
  "http://localhost:3002/?term=ay-2026-2027-first-semester#documents",
  "http://localhost:3002/publications/current?other=kept#documents",
])("copies a term-pinned exact document from %s", async (href) => {
  const { callback, writeText, location, history } = copyCallback(href);
  expect(await callback({ prefix: "records", id: "ID /#ü" })).toBe(true);
  const url = new URL(writeText.mock.calls[0][0]);
  expect(url.searchParams.get("term")).toBe("ay-2026-2027-first-semester");
  expect(library.parseDocumentHash(url.hash)).toMatchObject({ prefix: "records", id: "ID /#ü" });
  expect(location.href).toBe(href);
  expect(history.replaceState).not.toHaveBeenCalled();
});
it.each([false, true])(
  "makes the address-bar fallback identify B after viewing A; unavailable clipboard=%s",
  async (unavailable) => {
    const { callback, location, history, showToast } = copyCallback(
      "http://localhost:3002/#records-A",
      true,
      unavailable,
    );
    expect(await callback({ prefix: "records", id: "B" })).toBe(false);
    expect(location.searchParams.get("term")).toBe("ay-2026-2027-first-semester");
    expect(library.parseDocumentHash(location.hash)).toMatchObject({ id: "B" });
    expect(history.replaceState).toHaveBeenCalledWith(history.state, "", location.href);
    expect(showToast).toHaveBeenCalledWith(
      "Could not copy. You can copy the link from your address bar.",
    );
  },
);
