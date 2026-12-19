import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HistoryView } from "../src/components/admin/ui/history";

// Paging, rejection/retry, unstable loader identities and stale promises are
// exercised with real React effects in admin-kit.spec.ts and admin-kit-fix4.spec.ts.
// Server rendering must stay inert and must not misrepresent loading as empty.
describe("HistoryView server boundary", () => {
  it("renders loading without fetching or claiming there are no changes", () => {
    const load = vi.fn(async () => ({ events: [], nextCursor: null }));
    const html = renderToStaticMarkup(
      h(HistoryView, { entityKind: "record", entityId: "one", load }),
    );
    expect(html).toContain("Loading history");
    expect(html).not.toContain("No history yet");
    expect(load).not.toHaveBeenCalled();
  });
  it("renders another entity independently without invoking its loader on the server", () => {
    const load = vi.fn(async () => ({ events: [], nextCursor: "older" }));
    const html = renderToStaticMarkup(
      h(
        "div",
        null,
        h(HistoryView, { entityKind: "record", entityId: "one", load }),
        h(HistoryView, { entityKind: "project", entityId: "two", load }),
      ),
    );
    expect(html.match(/Loading history/g)).toHaveLength(2);
    expect(load).not.toHaveBeenCalled();
  });
});
