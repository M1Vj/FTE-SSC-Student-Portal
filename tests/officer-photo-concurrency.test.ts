import { afterEach, expect, it, vi } from "vitest";
import { saveOfficerPhoto } from "@/server/admin/officer-portraits";
import { SupabaseAdminStore } from "@/server/admin/supabase-store";
import { jpegPhoto } from "./fixtures/officer-photo-bytes";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const original = "officer-portraits/A/12345678-1234-4234-9234-123456789abc.jpg";
const jpeg = jpegPhoto();

it.each([
  { order: "replacement then replacement", first: jpeg, second: jpeg, prior: original },
  { order: "replacement then removal", first: jpeg, second: null, prior: original },
  { order: "removal then replacement", first: null, second: jpeg, prior: original },
  { order: "two first uploads", first: jpeg, second: jpeg, prior: null },
  {
    order: "replacement of a legacy photo then removal",
    first: jpeg,
    second: null,
    prior: "/images/officers/mara.jpg",
  },
])("retires managed objects on overlapping $order (#91)", async ({ first, second, prior }) => {
  const base = "https://photos.example.test";
  vi.stubEnv("SUPABASE_URL", base);
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic");
  const stores = [
    new SupabaseAdminStore(base, "synthetic"),
    new SupabaseAdminStore(base, "synthetic"),
  ] as const;
  const officer = {
    id: "A",
    name: "Synthetic Officer",
    position: "",
    committee: "",
    email: "",
    office_hours: "",
    active: true,
    portrait_path: prior,
  };
  const objects = new Set(prior?.startsWith("officer-portraits/") ? [prior] : []);
  const deletedPaths: string[] = [];
  const patchFilters: Array<string | null> = [];
  const bothRead = Promise.withResolvers<void>();
  const firstWrite = Promise.withResolvers<void>();
  let reads = 0;

  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/academic_terms")
      return Response.json([
        {
          id: "synthetic-term",
          is_current: true,
          starts_on: "2020-01-01",
          ends_on: "2099-12-31",
          publication_status: "published",
        },
      ]);
    if (url.pathname === "/rest/v1/meeting_attendance") return Response.json([]);
    if (url.pathname === "/rest/v1/officers" && init.method === "GET") {
      const snapshot = { ...officer };
      if (++reads === 2) bothRead.resolve();
      await bothRead.promise;
      return Response.json([snapshot]);
    }
    if (url.pathname === "/rest/v1/officers" && init.method === "PATCH") {
      if (new Headers(init.headers).get("x-request-id") === "second") await firstWrite.promise;
      if (
        url.searchParams.get("id") !== "eq.A" ||
        url.searchParams.get("term_id") !== "eq.synthetic-term"
      )
        return Response.json([], { status: 400 });
      const filter = url.searchParams.get("portrait_path");
      patchFilters.push(filter);
      const actual = officer.portrait_path ? `eq.${officer.portrait_path}` : "is.null";
      // PostgREST returns an empty representation when a PATCH matches zero rows.
      if (filter !== null && filter !== actual) return Response.json([]);
      officer.portrait_path = JSON.parse(init.body as string).portrait_path;
      firstWrite.resolve();
      return Response.json([officer]);
    }
    if (init.method === "POST" && url.pathname.startsWith("/storage/v1/object/")) {
      objects.add(url.pathname.slice("/storage/v1/object/".length));
      return Response.json({});
    }
    if (init.method === "DELETE" && url.pathname === "/storage/v1/object/officer-portraits") {
      for (const prefix of JSON.parse(init.body as string).prefixes) {
        const path = `officer-portraits/${prefix}`;
        deletedPaths.push(path);
        objects.delete(path);
      }
      return Response.json({});
    }
    throw new Error(`Unexpected mock request: ${init.method} ${url.pathname}`);
  });

  const [winner, loser] = await Promise.all([
    saveOfficerPhoto(stores[0], "A", first, { actor: "admin", requestId: "first" }),
    saveOfficerPhoto(stores[1], "A", second, { actor: "admin", requestId: "second" }),
  ]);

  expect(winner).toMatchObject({ ok: true });
  expect(loser).toMatchObject({ ok: false, error: { code: "conflict" } });
  expect(patchFilters).toEqual(Array(2).fill(prior ? `eq.${prior}` : "is.null"));
  if (prior?.startsWith("/images/")) expect(deletedPaths).toEqual([]);
  if (first) {
    expect(officer.portrait_path).toMatch(/^officer-portraits\/A\/[a-f0-9-]+\.jpg$/);
    expect([...objects]).toEqual([officer.portrait_path]);
  } else {
    expect(officer.portrait_path).toBeNull();
    expect(objects.size).toBe(0);
  }
});
