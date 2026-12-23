// Execute with --conditions=react-server. No browser, server, socket, or live data.
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire, register } from "node:module";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import path from "node:path";

const root = process.cwd();
const require = createRequire(pathToFileURL(path.join(root, "package.json")));
// Match Next's Node bootstrap before importing its async-local-storage modules.
globalThis.AsyncLocalStorage ??= AsyncLocalStorage;
// register() is supported on the project's Node 22.14 minimum.
register(new URL("./public-officer-attendance-rsc-loader.mjs", import.meta.url));
for (const key of Object.keys(process.env)) {
  if (key.includes("SUPABASE")) delete process.env[key];
}
process.env.SUPABASE_URL = "https://attendance-test.invalid";
process.env.SUPABASE_ANON_KEY = "synthetic-attendance-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-server-key";
const React = require("react");
const {
  renderToPipeableStream,
} = require("next/dist/compiled/react-server-dom-webpack/server.node");
const { createDedupeFetch } = require("next/dist/server/lib/dedupe-fetch");
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const terms = ["one", "two"].map((slug, index) => ({
  id: `T-${slug}`,
  council_id: "fte-ssc",
  slug,
  academic_year: "2026-2027",
  name: "First Semester",
  starts_on: "2000-01-01",
  ends_on: "2100-01-01",
  publication_status: "published",
  is_current: index === 0,
}));
const requests = [];
let masking = "off";
// Real Next render-level fetch dedupe over a fully synthetic, local transport.
// An optional-read signal opts out, so the loader must retain React.cache itself.
globalThis.fetch = createDedupeFetch(async (input, init) => {
  const url = new URL(String(input));
  assert.equal(url.origin, "https://attendance-test.invalid", "No network is permitted");
  const table = url.pathname.split("/").at(-1);
  if (table === "site_settings")
    return Response.json([{ council_id: "fte-ssc", amount_masking: masking }]);
  if (table === "academic_terms") return Response.json(terms);
  if (table !== "public_officer_meeting_attendance") return Response.json([]);
  assert.equal(new Headers(init?.headers).get("apikey"), "synthetic-attendance-anon");
  const termId = url.searchParams.get("p_term_key");
  assert.ok(terms.some((term) => term.id === termId));
  assert.ok(init?.signal instanceof AbortSignal);
  requests.push({ termId, signal: init.signal });
  // Allow both consumers to reach the same cold board read before it resolves.
  await new Promise((resolve) => setImmediate(resolve));
  return Response.json([
    {
      officer_id: "O-1",
      meeting_id: `M-${termId}`,
      meeting_date: "2026-09-01",
      meeting_type: "Regular",
      meeting_title: `Meeting for ${termId}`,
      status: "Present",
    },
  ]);
});
const { livePublicBoardRepository } = await import(
  pathToFileURL(path.join(root, "src/domain/live-public-board.ts"))
);
const { getSiteSettings } = await import(
  pathToFileURL(path.join(root, "src/domain/supabase-board-repository.ts"))
);
async function Consumer({ slug }) {
  // Exercise a resumed async server component, then the real terms/board awaits.
  await Promise.resolve();
  const [board, , implicit, explicit] = await Promise.all([
    livePublicBoardRepository.getPublicBoard(slug),
    livePublicBoardRepository.getPublishedTerms(),
    getSiteSettings(),
    getSiteSettings("fte-ssc"),
  ]);
  assert.equal(implicit.amountMasking, masking);
  assert.equal(explicit.amountMasking, masking);
  assert.equal(board.state, "ready");
  assert.equal(board.term.slug, slug);
  assert.equal(board.publication.officerAttendanceDetailsAvailable, true);
  assert.deepEqual(
    board.publication.meetings.map((meeting) => meeting.id),
    [`M-T-${slug}`],
  );
  return React.createElement("span", null, board.term.id);
}
async function render(slugs) {
  // Force cold persistent caches independently per render, using the real
  // cachePublicRead and unstable_cache code. The fake store does not coalesce.
  const entries = new Map();
  const lookups = { terms: 0, settings: 0 };
  const incrementalCache = {
    generateSimpleCacheKey: async (key) => key,
    get: async (key) => {
      if (key.includes("public-read-v1,terms")) lookups.terms++;
      if (key.includes("public-read-v1,site-settings")) lookups.settings++;
      return entries.get(key) ?? null;
    },
    set: async (key, value) => {
      entries.set(key, { value, isStale: false });
    },
  };
  await workAsyncStorage.run(
    { route: "/", incrementalCache },
    () =>
      new Promise((resolve, reject) => {
        const sink = new Writable({
          write(_chunk, _encoding, callback) {
            callback();
          },
        });
        sink.on("finish", resolve).on("error", reject);
        renderToPipeableStream(
          React.createElement(
            React.Fragment,
            null,
            ...slugs.map((slug, index) => React.createElement(Consumer, { slug, key: index })),
          ),
          {},
          { onError: reject },
        ).pipe(sink);
      }),
  );
  assert.deepEqual(lookups, { terms: 1, settings: 1 });
}
await render(["one", "one"]);
assert.equal(requests.length, 1, "Same-term cold consumers must share one optional request");
assert.equal(requests[0].signal.aborted, false);
const firstSignal = requests[0].signal;
masking = "all";
await render(["one", "one"]);
assert.equal(requests.length, 2, "A new render must not reuse the previous request cache");
assert.notEqual(requests[1].signal, firstSignal, "A new render must receive a fresh deadline");
await render(["one", "one", "two", "two"]);
assert.equal(requests.length, 4, "Different terms must retain separate optional requests");
assert.deepEqual(
  requests
    .slice(2)
    .map(({ termId }) => termId)
    .sort(),
  ["T-one", "T-two"],
);
assert.notEqual(requests[2].signal, requests[3].signal);
assert.ok(requests.every(({ signal }) => !signal.aborted));
console.log(
  JSON.stringify({
    sameTermRequests: 1,
    nextRenderRequests: 1,
    differentTermRequests: 2,
  }),
);
