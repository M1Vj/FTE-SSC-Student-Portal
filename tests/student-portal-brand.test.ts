import { expect, it } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/domain/site-settings";
import { metadata } from "../app/layout";
import manifest from "../app/manifest";

it("uses FTE SSC Student Portal for the default title, metadata, and manifest", () => {
  const name = "FTE SSC Student Portal";

  expect(DEFAULT_SITE_SETTINGS.boardTitle).toBe(name);
  expect(metadata.title).toEqual({
    default: `${name} · Open governance`,
    template: `%s · ${name}`,
  });
  expect(metadata.openGraph?.siteName).toBe(name);
  expect(manifest()).toMatchObject({ name, short_name: "Student Portal" });
});
