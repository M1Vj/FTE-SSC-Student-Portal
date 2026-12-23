import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
import { PublicThemeProvider } from "@/components/public/theme-provider";
import { ThemeToggle } from "@/components/public/theme-toggle";
import { EventHero } from "@/components/public/event-hero";
import { DocumentViewerDialog } from "@/components/public/document-viewer-dialog";
import FeedbackPage from "../app/(site)/(public)/feedback/page";
import { FeedbackDialogTrigger } from "../app/(site)/(public)/feedback/feedback-client";
import { CURRENT_EVENTS } from "@/domain/events-fixture";
import { publicThemeNoFlashScript } from "@/components/public/theme-script";
import { REVEAL_GROUPS } from "@/components/public/scroll-reveal";

afterEach(() => vi.unstubAllGlobals());

describe("public initial render matches SSR", () => {
  it("leaves the footer's independent hydration boundary to its own reveal effect", () => {
    expect(REVEAL_GROUPS.some(([selector]) => selector.includes(".public-footer"))).toBe(false);
  });
  it("theme text, attributes and both CSS icons stay identical before effects", () => {
    const render = () =>
      renderToString(createElement(PublicThemeProvider, null, createElement(ThemeToggle)));
    const server = render();
    const read = vi.fn(() => {
      throw new Error("Browser theme read during initial render");
    });
    vi.stubGlobal("window", { matchMedia: read, localStorage: { getItem: read } });
    expect(render()).toBe(server);
    expect(read).not.toHaveBeenCalled();
    expect(server).toContain("public-theme-icon-sun");
    expect(server).toContain("public-theme-icon-moon");
  });

  it("hero attributes start false on the server and first browser render", () => {
    const render = () =>
      renderToString(
        createElement(EventHero, {
          events: CURRENT_EVENTS,
          termSlug: "ay-2026-2027-first-semester",
        }),
      );
    const server = render();
    vi.stubGlobal("window", {
      location: { href: "http://localhost:3002/" },
      matchMedia: () => {
        throw new Error("Motion read during render");
      },
    });
    expect(render()).toBe(server);
    for (const name of ["rotating", "in-view", "motion-visible"])
      expect(server).toContain(`data-${name}="false"`);
  });

  it("feedback portal links resolve on the server and trigger does not read window.location during render", async () => {
    const serverTree = await FeedbackPage({
      searchParams: Promise.resolve({ term: "ay-2025-2026-second-semester" }),
    });
    const serverHtml = renderToString(serverTree);
    expect(serverHtml).toContain('href="/?term=ay-2025-2026-second-semester"');
    const triggerServer = renderToString(
      createElement(FeedbackDialogTrigger, { termQuery: "?term=ay-2025-2026-second-semester" }),
    );
    const read = vi.fn(() => {
      throw new Error("Browser location read during initial render");
    });
    vi.stubGlobal("window", {
      location: {
        get search() {
          return read();
        },
      },
    });
    expect(
      renderToString(
        createElement(FeedbackDialogTrigger, { termQuery: "?term=ay-2025-2026-second-semester" }),
      ),
    ).toBe(triggerServer);
    expect(read).not.toHaveBeenCalled();
  });

  it("document preview height does not read session storage during initial render", () => {
    const render = () =>
      renderToString(
        createElement(DocumentViewerDialog, {
          document: { id: "HYD-PREVIEW", title: "Preview", filePath: "/documents/TR-2026-27.pdf" },
          open: true,
          onOpenChange: () => undefined,
          onCopyLink: () => undefined,
        }),
      );
    const server = render();
    const read = vi.fn(() => "620");
    vi.stubGlobal("sessionStorage", { getItem: read });
    expect(render()).toBe(server);
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ["dark", false, "dark"],
    ["light", true, "light"],
    [null, true, "dark"],
    ["system", false, "light"],
  ])("blocking script honors stored %s and system dark=%s", (stored, systemDark, expected) => {
    const root = { dataset: {} as Record<string, string>, style: { colorScheme: "" } };
    const execute = new Function(
      "localStorage",
      "matchMedia",
      "document",
      publicThemeNoFlashScript(),
    );
    execute({ getItem: () => stored }, () => ({ matches: systemDark }), { documentElement: root });
    expect(root.dataset.theme).toBe(expected);
    expect(root.style.colorScheme).toBe(expected);
  });
});
