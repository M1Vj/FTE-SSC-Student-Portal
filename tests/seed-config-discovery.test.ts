import { describe, expect, it } from "vitest";
import live from "../playwright.live.config";
import seed from "../playwright.seed.config";

const files = [
  "seed-demo.spec.ts",
  "other-seed-demo.spec.ts",
  "live-admin-smoke.spec.ts",
  "live-db.spec.ts",
  "live-public-pages.spec.ts",
  "livefix.spec.ts",
];

function matchedFiles(matcher: unknown, directory: string) {
  if (!(matcher instanceof RegExp)) throw new Error("Expected an explicit spec matcher");
  return files.filter((file) => matcher.test(directory + file));
}

describe.each(["/checkout/tests/e2e-live/", "C:\\checkout\\tests\\e2e-live\\"])(
  "Playwright discovery in %s",
  (directory) => {
    it("excludes only the guarded seed spec from both LIVE projects", () => {
      const projects = live.projects ?? [];
      expect(projects.map(({ name }) => name)).toEqual(["chromium", "mobile"]);
      for (const project of projects) {
        expect(project.testDir ?? live.testDir).toBe("./tests/e2e-live");
        expect(matchedFiles(project.testIgnore ?? live.testIgnore, directory)).toEqual([
          "seed-demo.spec.ts",
        ]);
      }
    });

    it("selects only the exact seed spec in the SEED project", () => {
      const projects = seed.projects ?? [];
      expect(projects.map(({ name }) => name)).toEqual(["seed"]);
      for (const project of projects) {
        expect(project.testDir ?? seed.testDir).toBe("./tests/e2e-live");
        expect(matchedFiles(project.testMatch ?? seed.testMatch, directory)).toEqual([
          "seed-demo.spec.ts",
        ]);
      }
    });
  },
);
