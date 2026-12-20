import { describe, expect, it, vi } from "vitest";

import { redirectToPublicSection } from "../src/components/public/legacy-public-route-redirect";

vi.mock("next/navigation", () => ({
  redirect: (location: string) => {
    throw new Error(location);
  },
}));

describe("legacy public section redirects", () => {
  it.each([
    [undefined, "/#records"],
    ["historical", "/?term=historical#records"],
    ["", "/?term=#records"],
    [["historical", "current"], "/?term=historical&term=current#records"],
    [["historical", "historical"], "/?term=historical&term=historical#records"],
    [["", "historical"], "/?term=&term=historical#records"],
    ["a b&c", "/?term=a%20b%26c#records"],
  ] as const)("preserves the shape of term %j", async (term, location) => {
    await expect(
      redirectToPublicSection(Promise.resolve({ term, unexpected: "discard" }), "records"),
    ).rejects.toThrow(new Error(location));
  });
});
