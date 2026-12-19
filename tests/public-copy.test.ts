import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PublicCopyProvider, usePublicCopy } from "@/components/public/public-copy";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";

function Probe() {
  const copy = usePublicCopy();
  return createElement("p", null, copy.projectsSubtitle);
}

describe("public copy provider", () => {
  it("renders fixture defaults without Supabase", () => {
    const html = renderToStaticMarkup(
      createElement(PublicCopyProvider, { settings: DEFAULT_SITE_SETTINGS }, createElement(Probe)),
    );
    expect(html).toContain(DEFAULT_SITE_SETTINGS.projectsSubtitle);
  });

  it("renders customized settings", () => {
    const html = renderToStaticMarkup(
      createElement(
        PublicCopyProvider,
        { settings: { ...DEFAULT_SITE_SETTINGS, projectsSubtitle: "Made visible." } },
        createElement(Probe),
      ),
    );
    expect(html).toContain("Made visible.");
  });
});
