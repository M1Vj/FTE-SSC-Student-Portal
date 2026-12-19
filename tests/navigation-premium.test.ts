import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AdminError from "../app/(admin)/admin/error";
import AdminLoading from "../app/(admin)/admin/loading";

describe("admin route boundary landmarks", () => {
  it("keeps the titled error and its polite status inside the shell's single main landmark", () => {
    const markup = renderToStaticMarkup(
      createElement(AdminError, { error: new Error("test"), reset: () => {} }),
    );
    expect(markup).not.toMatch(/<main[\s>]/);
    expect(markup).not.toMatch(/<h1[\s>]/);
    expect(markup).toContain('aria-labelledby="admin-error-title"');
    expect(markup).toMatch(/<h2[^>]+id="admin-error-title"[^>]+tabindex="-1"/);
    const statusTags = markup.match(/<[^>]+\srole="status"[^>]*>/g) ?? [];
    expect(statusTags).toHaveLength(1);
    expect(statusTags[0]?.match(/\saria-live="([^"]+)"/)?.[1] ?? "polite").toBe("polite");
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain("Try again");
  });

  it("keeps the busy loading region inside the shell's single main landmark", () => {
    const markup = renderToStaticMarkup(createElement(AdminLoading));
    expect(markup).not.toMatch(/<main[\s>]/);
    expect(markup).toContain('aria-busy="true"');
  });
});
