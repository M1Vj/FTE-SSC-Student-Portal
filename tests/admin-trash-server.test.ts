import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/cron/trash-purge/route";
import {
  emptyTrashAction,
  listTrash,
  purgeTrashAction,
  restoreTrashAction,
} from "@/server/admin/actions/trash";
import { moveDeletedStorage, processTrashStorage } from "@/server/admin/trash-storage";

const mocks = vi.hoisted(() => ({ guard: vi.fn(), requireSuperAdmin: vi.fn(), cache: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: mocks.cache,
  revalidateTag: mocks.cache,
  updateTag: mocks.cache,
}));
vi.mock("@/server/admin/guard", () => ({ guardMutation: mocks.guard }));
vi.mock("@/server/admin/permissions", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));

const id = "00000000-0000-4000-8000-000000000011";
const lease = "00000000-0000-4000-8000-000000000012";
const path = "00000000-0000-4000-8000-000000000013.pdf";
const bucket = "council-documents";
const trashPath = `${id}/${bucket}/${path}`;
const moveIn = {
  bucketId: bucket,
  sourceKey: path,
  destinationBucket: "trash",
  destinationKey: trashPath,
};
const moveOut = {
  bucketId: "trash",
  sourceKey: trashPath,
  destinationBucket: bucket,
  destinationKey: path,
};
const origin = "https://storage.example.invalid";
const missing = () => new Response(null, { status: 404 });
const request = (secret?: string) =>
  new Request("https://site.example.invalid/api/cron/trash-purge", {
    headers: secret ? { Authorization: `Bearer ${secret}` } : {},
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", origin);
  vi.stubEnv("SUPABASE_ANON_KEY", "synthetic-anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service");
  vi.stubEnv("CRON_SECRET", "synthetic-cron");
  mocks.guard.mockResolvedValue({
    ok: true,
    mode: "live",
    data: { actor: "Fixture", requestId: id },
  });
  mocks.requireSuperAdmin.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function backend() {
  let state = "pending";
  let status = "trashed";
  let storage = `${bucket}/${path}`;
  let failMove = false;
  let failDelete = false;
  let failMark = false;
  let expired = false;
  let kept = false;
  let loseRestore = false;
  let restoreCount = 0;
  let sourceTrashId: string | undefined;
  let manifestPath = trashPath;
  let conflict: string | undefined;
  const calls: [string, unknown][] = [];
  const transport = vi.fn(async (url: string, init: RequestInit) => {
    const pathname = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    calls.push([pathname, body]);
    const objects = [
      {
        bucket,
        path,
        trash_path: manifestPath,
        state,
        ...(sourceTrashId !== undefined ? { source_trash_id: sourceTrashId } : {}),
      },
    ];
    switch (pathname) {
      case "/rest/v1/rpc/admin_trash_claim_storage":
        return Response.json({
          lease,
          objects: kept ? [] : objects,
          kind: "uploaded_document",
          keptPaths: kept ? [trashPath] : [],
        });
      case "/rest/v1/rpc/admin_trash_object_state":
        state = body.p_states[0]?.state ?? state;
        return Response.json({ trashId: id, objects });
      case "/rest/v1/rpc/admin_trash_restore":
        if (conflict) return Response.json({ code: "PT409", message: conflict }, { status: 409 });
        if (status !== "restored") {
          status = "restored";
          state = "return_pending";
          restoreCount++;
        }
        if (loseRestore) {
          loseRestore = false;
          throw new Error("Connection closed after SQL commit.");
        }
        return Response.json({
          trashId: id,
          kind: "uploaded_document",
          objects: [{ ...objects[0], state }],
          skippedLinks: [],
        });
      case "/rest/v1/rpc/admin_trash_pending_objects":
        return Response.json(
          (status === "trashed" && state === "pending") ||
            (status === "restored" && state === "return_pending")
            ? [{ trashId: id, kind: "uploaded_document", status, objects }]
            : [],
        );
      case "/rest/v1/rpc/admin_trash_purge":
        if (expired || body.p_id === id || body.p_all) status = "purging";
        return Response.json({
          purged:
            status === "purging"
              ? [
                  {
                    trashId: id,
                    trashPaths: kept ? [] : [trashPath],
                    keptPaths: kept ? [trashPath] : [],
                  },
                ]
              : [],
        });
      case "/rest/v1/rpc/admin_trash_mark_purged":
        if (failMark) return Response.json({}, { status: 503 });
        status = "purged";
        return Response.json({ purgedIds: [id] });
      case "/storage/v1/object/move":
        if (failMove) return new Response(null, { status: 503 });
        if (storage !== `${body.bucketId}/${body.sourceKey}`) return missing();
        storage = `${body.destinationBucket}/${body.destinationKey}`;
        return Response.json({});
      case "/storage/v1/object/trash":
        if (failDelete) return new Response(null, { status: 503 });
        if (!storage) return missing();
        storage = "";
        return Response.json([]);
      default:
        if (pathname.startsWith("/storage/v1/object/info/"))
          return pathname.endsWith(`/${storage}`) ? Response.json({}) : missing();
        throw new Error(`Unexpected request ${pathname}`);
    }
  });
  vi.stubGlobal("fetch", transport);
  return {
    calls,
    transport,
    get state() {
      return state;
    },
    get status() {
      return status;
    },
    get restoreCount() {
      return restoreCount;
    },
    loseRestore: () => {
      loseRestore = true;
    },
    keepBytes: () => {
      kept = true;
    },
    transferFrom: (donor: string) => {
      sourceTrashId = donor;
      manifestPath = `${donor}/${bucket}/${path}`;
      storage = `trash/${manifestPath}`;
      state = "moved";
    },
    setManifest: (next: {
      sourceTrashId?: string;
      manifestPath?: string;
      state?: string;
      storage?: string;
    }) => {
      if ("sourceTrashId" in next) sourceTrashId = next.sourceTrashId;
      if (next.manifestPath !== undefined) manifestPath = next.manifestPath;
      if (next.state !== undefined) state = next.state;
      if (next.storage !== undefined) storage = next.storage;
    },
    failMove: (value: boolean) => {
      failMove = value;
    },
    failDelete: (value: boolean) => {
      failDelete = value;
    },
    failMark: (value: boolean) => {
      failMark = value;
    },
    expire: () => {
      expired = true;
    },
    conflict: (value: string) => {
      conflict = value;
    },
  };
}

describe("Trash server operations", () => {
  it("moves the manifest file to Trash and restores it to the original bucket", async () => {
    const stub = backend();
    await expect(moveDeletedStorage(id, "uploaded_document", "request")).resolves.toEqual({
      trashId: id,
    });
    expect(await restoreTrashAction(id)).toMatchObject({
      ok: true,
      data: { trashId: id, unavailableFiles: 0 },
    });
    expect(stub.calls.filter(([url]) => url === "/storage/v1/object/move")).toEqual([
      ["/storage/v1/object/move", moveIn],
      ["/storage/v1/object/move", moveOut],
    ]);
    expect(stub.calls.filter(([url]) => url.endsWith("admin_trash_object_state"))).toEqual([
      [
        "/rest/v1/rpc/admin_trash_object_state",
        { p_id: id, p_lease: lease, p_states: [{ trash_path: trashPath, state: "moved" }] },
      ],
      [
        "/rest/v1/rpc/admin_trash_object_state",
        { p_id: id, p_lease: lease, p_states: [{ trash_path: trashPath, state: "returned" }] },
      ],
    ]);
  });

  it.each(["restore action", "cron"] as const)(
    "given a lost restore response, resumes the return through %s without repeating SQL restoration",
    async (resumeWith) => {
      const stub = backend();
      await moveDeletedStorage(id, "uploaded_document", "request");
      stub.loseRestore();
      expect(await restoreTrashAction(id)).toMatchObject({
        ok: false,
        error: { code: "upstream_error" },
      });
      expect(stub.state).toBe("return_pending");
      expect(stub.restoreCount).toBe(1);
      if (resumeWith === "restore action")
        expect(await restoreTrashAction(id)).toMatchObject({ ok: true, data: { trashId: id } });
      else expect((await GET(request("synthetic-cron"))).status).toBe(200);
      expect(stub.restoreCount).toBe(1);
      expect(stub.state).toBe("returned");
      expect(stub.calls.filter(([url]) => url === "/storage/v1/object/move")).toEqual([
        ["/storage/v1/object/move", moveIn],
        ["/storage/v1/object/move", moveOut],
      ]);
    },
  );

  it("given a live shared reference, reports the kept key and sends no Storage delete", async () => {
    const stub = backend();
    await moveDeletedStorage(id, "uploaded_document", "request");
    stub.keepBytes();
    expect(await purgeTrashAction(id)).toMatchObject({
      ok: true,
      data: { purgedIds: [id], keptPaths: [trashPath] },
    });
    expect(stub.calls.some(([url]) => url.endsWith("/object/trash"))).toBe(false);
  });

  it("given a transferred manifest entry, returns bytes using the donor's key", async () => {
    const stub = backend();
    const donor = "00000000-0000-4000-8000-000000000014";
    stub.transferFrom(donor);
    expect(await restoreTrashAction(id)).toMatchObject({
      ok: true,
      data: { trashId: id, unavailableFiles: 0 },
    });
    expect(stub.calls.filter(([url]) => url === "/storage/v1/object/move")).toEqual([
      ["/storage/v1/object/move", { ...moveOut, sourceKey: `${donor}/${bucket}/${path}` }],
    ]);
    expect(stub.state).toBe("returned");
  });

  it("accepts a transferred manifest source_trash_id during non-restored trashed and purging processing", async () => {
    const donor = "00000000-0000-4000-8000-000000000014";
    const donorPath = `${donor}/${bucket}/${path}`;

    const trashedStub = backend();
    trashedStub.setManifest({
      sourceTrashId: donor,
      manifestPath: donorPath,
      state: "pending",
      storage: `${bucket}/${path}`,
    });
    await expect(processTrashStorage(id, "trashed", "uploaded_document")).resolves.toEqual({
      incomplete: false,
      unavailableFiles: 0,
      keptPaths: [],
    });
    expect(trashedStub.calls.filter(([url]) => url === "/storage/v1/object/move")).toEqual([
      ["/storage/v1/object/move", { ...moveIn, destinationKey: donorPath }],
    ]);
    expect(trashedStub.state).toBe("moved");

    const purgingStub = backend();
    purgingStub.transferFrom(donor);
    await expect(
      processTrashStorage(id, "purging", undefined, Date.now() + 35_000, [donorPath]),
    ).resolves.toEqual({
      incomplete: false,
      unavailableFiles: 0,
      keptPaths: [],
    });
    expect(purgingStub.calls.filter(([url]) => url === "/storage/v1/object/trash")).toEqual([
      ["/storage/v1/object/trash", { prefixes: [donorPath] }],
    ]);
    expect(purgingStub.status).toBe("purged");
  });

  it.each([
    {
      label: "mismatched donor UUID",
      sourceTrashId: "00000000-0000-4000-8000-000000000015",
      manifestPath: `00000000-0000-4000-8000-000000000014/${bucket}/${path}`,
    },
    {
      label: "invalid non-UUID source_trash_id",
      sourceTrashId: "../escape",
      manifestPath: `../escape/${bucket}/${path}`,
    },
    {
      label: "empty source_trash_id",
      sourceTrashId: "",
      manifestPath: `/${bucket}/${path}`,
    },
  ])(
    "rejects non-restored manifest objects with a $label",
    async ({ sourceTrashId, manifestPath }) => {
      for (const status of ["trashed", "purging"] as const) {
        const stub = backend();
        stub.setManifest({
          sourceTrashId,
          manifestPath,
          state: status === "trashed" ? "pending" : "moved",
          storage: status === "trashed" ? `${bucket}/${path}` : `trash/${manifestPath}`,
        });
        await expect(
          processTrashStorage(
            id,
            status,
            status === "trashed" ? "uploaded_document" : undefined,
            Date.now() + 35_000,
            status === "purging" ? [manifestPath] : undefined,
          ),
        ).resolves.toMatchObject({ incomplete: true });
        expect(stub.calls.some(([url]) => url === "/storage/v1/object/move")).toBe(false);
        expect(stub.calls.some(([url]) => url === "/storage/v1/object/trash")).toBe(false);
        expect(stub.calls.some(([url]) => url.endsWith("admin_trash_mark_purged"))).toBe(false);
      }
    },
  );

  it("keeps a failed move pending and completes it on the next cron request", async () => {
    const stub = backend();
    stub.failMove(true);
    expect(await moveDeletedStorage(id, "uploaded_document", "request")).toEqual({
      trashId: id,
      storageCleanupIncomplete: true,
    });
    expect(stub.state).toBe("pending");
    stub.failMove(false);
    expect((await GET(request("synthetic-cron"))).status).toBe(200);
    expect(stub.state).toBe("moved");
  });

  it("retries purge after a failed bytes delete and a lost mark, then succeeds on already-absent bytes", async () => {
    const stub = backend();
    stub.expire();
    stub.failDelete(true);
    expect((await GET(request("synthetic-cron"))).status).toBe(503);
    expect(stub.status).toBe("purging");
    expect(stub.calls.some(([url]) => url.endsWith("admin_trash_mark_purged"))).toBe(false);
    stub.failDelete(false);
    stub.failMark(true);
    expect((await GET(request("synthetic-cron"))).status).toBe(503);
    expect(stub.status).toBe("purging");
    stub.failMark(false);
    expect((await GET(request("synthetic-cron"))).status).toBe(200);
    const wire = stub.calls.filter(
      ([url]) => url.endsWith("/object/trash") || url.endsWith("admin_trash_mark_purged"),
    );
    expect(wire.map(([url]) => url.split("/").at(-1))).toEqual([
      "trash",
      "trash",
      "admin_trash_mark_purged",
      "trash",
      "admin_trash_mark_purged",
    ]);
    expect(stub.status).toBe("purged");
  });

  it("rejects a missing or incorrect bearer and an unconfigured cron secret", async () => {
    const stub = backend();
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request("wrong"))).status).toBe(401);
    expect(stub.transport).not.toHaveBeenCalled();
    expect((await GET(request("synthetic-cron"))).status).toBe(200);
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(request("synthetic-cron"))).status).toBe(401);
  });

  it("denies all operations to an officer before calling Supabase", async () => {
    const stub = backend();
    mocks.requireSuperAdmin.mockRejectedValue(new Error("Redirect to admin"));
    const denial = {
      ok: false,
      error: { code: "forbidden", message: "Only a council admin can do this." },
    };
    mocks.guard.mockResolvedValue(denial);
    await expect(listTrash()).rejects.toThrow("Redirect to admin");
    for (const result of await Promise.all([
      restoreTrashAction(id),
      purgeTrashAction(id),
      emptyTrashAction(),
    ]))
      expect(result).toEqual(denial);
    expect(mocks.guard.mock.calls).toEqual(Array.from({ length: 3 }, () => ["admin-hard-delete"]));
    expect(stub.transport).not.toHaveBeenCalled();
  });

  it("returns the precise PT409 restore message without moving bytes", async () => {
    const stub = backend();
    const message =
      "Fixture payable was closed out after this was deleted. Reopen it, then restore.";
    stub.conflict(message);
    expect(await restoreTrashAction(id)).toEqual({
      ok: false,
      error: { code: "conflict", message },
    });
    expect(stub.transport).toHaveBeenCalledTimes(1);
  });
});
