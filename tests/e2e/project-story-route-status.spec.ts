import { expect, test } from "@playwright/test";
import { DURABLE_PROJECT_IDENTITIES } from "@/domain/public-board-fixture";

const currentTerm = "ay-2026-2027-first-semester";
const historicalTerm = "ay-2025-2026-second-semester";

test.describe("project story route status", () => {
  test("all durable project identities remain reachable for the current publication", async ({
    request,
  }) => {
    for (const { slug } of DURABLE_PROJECT_IDENTITIES) {
      const response = await request.get(`/projects/${slug}?term=${currentTerm}`);
      expect(response.status(), `${slug} should resolve`).toBe(200);
      const body = await response.text();
      expect(body, `${slug} should render a project story shell`).toContain(
        "data-project-story-page",
      );
      expect(body, `${slug} should preserve the requested term`).toContain(
        `data-term="${currentTerm}"`,
      );
    }
  });

  test("term-aware historical stories preserve the query while unknown slugs are real 404s", async ({
    request,
  }) => {
    const historicalResponse = await request.get(
      `/projects/peer-tutoring-circles?term=${historicalTerm}`,
    );
    expect(historicalResponse.status()).toBe(200);
    expect(await historicalResponse.text()).toContain(`data-term="${historicalTerm}"`);

    const unknownResponse = await request.get(`/projects/not-a-project?term=${currentTerm}`);
    expect(unknownResponse.status()).toBe(404);
    expect(await unknownResponse.text()).toContain("That page is not published.");
  });

  test("past-term canonicals retain their publication and resolve successfully", async ({
    request,
  }) => {
    for (const path of [
      `/projects/peer-tutoring-circles?term=${historicalTerm}`,
      `/publication/${historicalTerm}/projects/peer-tutoring-circles`,
    ]) {
      const response = await request.get(path);
      expect(response.status()).toBe(200);
      const body = await response.text();
      const canonical = body.match(/<link rel="canonical" href="([^"]+)"/);
      expect(canonical).not.toBeNull();
      const url = new URL(canonical![1]);
      expect(url.pathname).toBe("/projects/peer-tutoring-circles");
      expect(url.searchParams.get("term")).toBe(historicalTerm);
      expect((await request.get(`${url.pathname}${url.search}`)).status()).toBe(200);
    }
  });

  test("current story metadata keeps its canonical and publishes story social tags", async ({
    request,
  }) => {
    const response = await request.get("/projects/project-basa");
    expect(response.status()).toBe(200);
    const body = await response.text();
    const canonical = body.match(/<link rel="canonical" href="([^"]+)"/);
    expect(canonical).not.toBeNull();
    expect(new URL(canonical![1]).pathname).toBe("/projects/project-basa");
    expect(new URL(canonical![1]).search).toBe("");
    const ogTitle = body.match(/<meta property="og:title" content="([^"]+)"/);
    const twitterTitle = body.match(/<meta name="twitter:title" content="([^"]+)"/);
    expect(twitterTitle?.[1]).toBe(ogTitle?.[1]);
    expect(twitterTitle?.[1]).toContain("Basa");
    expect(body).toMatch(/<meta property="og:image" content="[^"]*\/brand\/ssc-logo-blue.svg"/);
  });
});
