import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { PUBLIC_SETTING_FIELDS } from "@/components/admin/settings/public-field-map";
it("maps every exposed text setting to a public route and element, with unique keys", () => {
  const source = readFileSync("src/components/admin/settings/settings-client.tsx", "utf8");
  const exposed = [...source.matchAll(/textField\(\s*"([a-zA-Z0-9]+)"/g)].map((m) => m[1]);
  expect([...new Set(PUBLIC_SETTING_FIELDS.map((f) => f.key))].sort()).toEqual(
    [...new Set(exposed)].sort(),
  );
  expect(PUBLIC_SETTING_FIELDS.every((f) => f.route.startsWith("/") && f.selector && f.label)).toBe(
    true,
  );
  for (const hidden of [
    "primaryCta",
    "secondaryCta",
    "featuredEvent",
    "featuredInitiative",
    "announcementCount",
  ])
    expect(exposed).not.toContain(hidden);
});
