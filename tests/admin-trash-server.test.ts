import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/cron/trash-purge/route";
import {
  emptyTrashAction,
  listTrash,
  prepareEmptyTrashAction,
  purgeTrashAction,
  restoreTrashAction,
} from "@/server/admin/actions/trash";
import {
  addSandboxTrash,
  emptySandboxTrash,
  prepareSandboxEmptyTrash,
  purgeSandboxTrashDetailed,
  restoreSandboxTrash,
  SandboxTrashCapture,
} from "@/server/admin/sandbox-trash";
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
        return Response.json({ trashId: id, objects: [{ ...objects[0], state }] });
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
        if (expired || body.p_id === id) status = "purging";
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
      prepareEmptyTrashAction(),
      emptyTrashAction(id),
    ]))
      expect(result).toEqual(denial);
    expect(mocks.guard.mock.calls).toEqual(Array.from({ length: 4 }, () => ["admin-hard-delete"]));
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

  it("rejects malformed confirmation IDs before calling Supabase", async () => {
    const stub = backend();
    expect(await emptyTrashAction("not-a-uuid")).toEqual({
      ok: false,
      error: { code: "invalid_input", message: "Open Empty Trash again to confirm." },
    });
    expect(stub.transport).not.toHaveBeenCalled();
  });

  it("prepares and executes exact-set Empty Trash, handles PT409 conflicts, and retries only pending rows", async () => {
    const confirmationId = "00000000-0000-4000-8000-000000000101";
    const id1 = "00000000-0000-4000-8000-000000000111";
    const id2 = "00000000-0000-4000-8000-000000000112";
    const id3Arrived = "00000000-0000-4000-8000-000000000113";
    const path1 = "00000000-0000-4000-8000-000000000121.pdf";
    const path2 = "00000000-0000-4000-8000-000000000122.pdf";
    const path3 = "00000000-0000-4000-8000-000000000123.pdf";
    const tp1 = `${id1}/${bucket}/${path1}`;
    const tp2 = `${id2}/${bucket}/${path2}`;
    const tp3 = `${id3Arrived}/${bucket}/${path3}`;

    const rows = new Map<
      string,
      { status: string; path: string; trashPath: string; state: string }
    >([
      [id1, { status: "trashed", path: path1, trashPath: tp1, state: "moved" }],
      [id2, { status: "trashed", path: path2, trashPath: tp2, state: "moved" }],
    ]);
    let committed = false;
    let conflictOnConfirm = false;
    let failSecondDelete = true;
    const deletedPrefixes: string[] = [];

    const transport = vi.fn(async (url: string, init: RequestInit) => {
      const pathname = new URL(url).pathname;
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      if (pathname === "/rest/v1/rpc/admin_trash_prepare_empty") {
        return Response.json({
          confirmationId,
          itemIds: [id1, id2],
          itemCount: 2,
          totalEligible: 2,
          hasMore: false,
          expiresAt: "2026-12-05T00:00:00Z",
        });
      }
      if (pathname === "/rest/v1/rpc/admin_trash_empty_confirmed") {
        expect(body).toEqual({ p_confirmation_id: confirmationId, p_actor: "Fixture" });
        if (conflictOnConfirm) {
          return Response.json(
            {
              code: "PT409",
              message:
                "Trash changed since you opened Empty Trash. Review the updated list and confirm again.",
            },
            { status: 409 },
          );
        }
        const alreadyCommitted = committed;
        committed = true;
        const purgingIds = [id1, id2].filter((candidate) => {
          const row = rows.get(candidate)!;
          if (!alreadyCommitted) row.status = "purging";
          return row.status === "purging";
        });
        return Response.json({
          alreadyCommitted,
          confirmationId,
          purgedIds: [id1, id2],
          keptPaths: [],
          purged: purgingIds.map((candidate) => ({
            trashId: candidate,
            trashPaths: [rows.get(candidate)!.trashPath],
            keptPaths: [],
          })),
        });
      }
      if (pathname === "/rest/v1/rpc/admin_trash_claim_storage") {
        const row = rows.get(body.p_id)!;
        return Response.json({
          lease,
          kind: "uploaded_document",
          keptPaths: [],
          objects: [{ bucket, path: row.path, trash_path: row.trashPath, state: row.state }],
        });
      }
      if (pathname === "/rest/v1/rpc/admin_trash_object_state") {
        return Response.json({ trashId: body.p_id, objects: [] });
      }
      if (pathname === "/rest/v1/rpc/admin_trash_mark_purged") {
        for (const purgedId of body.p_ids as string[]) rows.get(purgedId)!.status = "purged";
        return Response.json({ purgedIds: body.p_ids });
      }
      if (pathname === "/storage/v1/object/trash") {
        const prefixes = body.prefixes as string[];
        if (failSecondDelete && prefixes.includes(tp2)) return new Response(null, { status: 503 });
        deletedPrefixes.push(...prefixes);
        return Response.json([]);
      }
      throw new Error(`Unexpected request ${pathname}`);
    });
    vi.stubGlobal("fetch", transport);

    const prepared = await prepareEmptyTrashAction();
    expect(prepared).toMatchObject({
      ok: true,
      data: { confirmationId, itemIds: [id1, id2], itemCount: 2, hasMore: false },
    });

    // Conflict fails closed with zero Storage DELETE calls.
    conflictOnConfirm = true;
    expect(await emptyTrashAction(confirmationId)).toEqual({
      ok: false,
      error: {
        code: "conflict",
        message:
          "Trash changed since you opened Empty Trash. Review the updated list and confirm again.",
      },
    });
    expect(deletedPrefixes).toEqual([]);

    // New item arrives after preview; first submit deletes id1, fails Storage DELETE on id2.
    conflictOnConfirm = false;
    rows.set(id3Arrived, { status: "trashed", path: path3, trashPath: tp3, state: "moved" });
    expect(await emptyTrashAction(confirmationId)).toEqual({
      ok: false,
      error: {
        code: "upstream_error",
        mutationApplied: true,
        message: "The batch was deleted, but some files still need cleanup. Retry this batch.",
      },
    });
    expect(deletedPrefixes).toEqual([tp1]);
    expect(rows.get(id1)!.status).toBe("purged");
    expect(rows.get(id2)!.status).toBe("purging");
    expect(rows.get(id3Arrived)!.status).toBe("trashed");

    // Retry with SAME confirmationId resumes ONLY id2 and never touches id3Arrived.
    failSecondDelete = false;
    expect(await emptyTrashAction(confirmationId)).toEqual({
      ok: true,
      mode: "live",
      data: { purgedIds: [id1, id2], keptPaths: [] },
    });
    expect(deletedPrefixes).toEqual([tp1, tp2]);
    expect(rows.get(id2)!.status).toBe("purged");
    expect(rows.get(id3Arrived)!.status).toBe("trashed");
  });

  it("distinguishes a busy batch and a lost response from an invalidated confirmation", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json(
            { code: "PT409", message: "Files are still being processed. Try again in a moment." },
            { status: 409 },
          ),
        )
        .mockRejectedValueOnce(new Error("private transport detail")),
    );
    for (const message of [/still being processed/, /could not be confirmed/]) {
      expect(await emptyTrashAction(id)).toMatchObject({
        ok: false,
        error: { code: "upstream_error", message: expect.stringMatching(message) },
      });
    }
    expect(mocks.guard).toHaveBeenCalledTimes(2);
  });

  it("handles shared-attachment storage orderings (trashed donor, purged donor transfer, purging donor reclaim) and honest restore verification", async () => {
    const donorId = "00000000-0000-4000-8000-000000000201";
    const sibId = "00000000-0000-4000-8000-000000000202";
    const sharedPath = "00000000-0000-4000-8000-000000000203.pdf";
    const donorKey = `${donorId}/${bucket}/${sharedPath}`;

    function sharedBackend() {
      const storage = new Set<string>([`trash/${donorKey}`]);
      const deletes: string[] = [];
      const moves: unknown[] = [];
      let donorStatus: "trashed" | "purging" | "purged" = "trashed";
      let sibStatus: "trashed" | "restored" | "purging" | "purged" = "trashed";
      let owner: "donor" | "sibling" = "donor";
      let objState = "moved";
      let verifyObjects: { bucket: string; path: string }[] | undefined;
      let infoStatusOverride: number | undefined;

      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init: RequestInit) => {
          const pathname = new URL(url).pathname;
          const body = init.body ? JSON.parse(init.body as string) : undefined;
          if (pathname === "/rest/v1/rpc/admin_trash_purge") {
            const target = body.p_id as string;
            if (target === donorId) {
              donorStatus = "purging";
              if (owner === "donor" && sibStatus === "trashed") {
                owner = "sibling";
                return Response.json({
                  purged: [{ trashId: donorId, trashPaths: [], keptPaths: [donorKey] }],
                });
              }
              return Response.json({
                purged: [
                  {
                    trashId: donorId,
                    trashPaths: owner === "donor" ? [donorKey] : [],
                    keptPaths: [],
                  },
                ],
              });
            }
            sibStatus = "purging";
            return Response.json({
              purged: [
                {
                  trashId: sibId,
                  trashPaths: owner === "sibling" ? [donorKey] : [],
                  keptPaths: [],
                },
              ],
            });
          }
          if (pathname === "/rest/v1/rpc/admin_trash_restore") {
            sibStatus = "restored";
            if (owner === "donor" && (donorStatus === "trashed" || donorStatus === "purging")) {
              owner = "sibling";
            }
            const objects =
              owner === "sibling"
                ? [
                    {
                      bucket,
                      path: sharedPath,
                      trash_path: donorKey,
                      source_trash_id: donorId,
                      state: "return_pending",
                    },
                  ]
                : [];
            if (objects.length) objState = "return_pending";
            return Response.json({
              trashId: sibId,
              kind: "uploaded_document",
              objects,
              skippedLinks: [],
              ...(verifyObjects ? { verifyObjects } : {}),
            });
          }
          if (pathname === "/rest/v1/rpc/admin_trash_claim_storage") {
            const target = body.p_id as string;
            const owns =
              (target === donorId && owner === "donor") ||
              (target === sibId && owner === "sibling");
            return Response.json({
              lease,
              kind: "uploaded_document",
              keptPaths: [],
              objects: owns
                ? [
                    {
                      bucket,
                      path: sharedPath,
                      trash_path: donorKey,
                      ...(target === sibId ? { source_trash_id: donorId } : {}),
                      state: objState,
                    },
                  ]
                : [],
            });
          }
          if (pathname === "/rest/v1/rpc/admin_trash_object_state") {
            const target = body.p_id as string;
            if (body.p_states?.[0]?.state) objState = body.p_states[0].state;
            const owns =
              (target === donorId && owner === "donor") ||
              (target === sibId && owner === "sibling");
            return Response.json({
              trashId: target,
              objects: owns
                ? [
                    {
                      bucket,
                      path: sharedPath,
                      trash_path: donorKey,
                      ...(target === sibId ? { source_trash_id: donorId } : {}),
                      state: objState,
                    },
                  ]
                : [],
            });
          }
          if (pathname === "/rest/v1/rpc/admin_trash_mark_purged") {
            for (const target of body.p_ids as string[]) {
              if (target === donorId) donorStatus = "purged";
              if (target === sibId) sibStatus = "purged";
            }
            return Response.json({ purgedIds: body.p_ids });
          }
          if (pathname === "/storage/v1/object/move") {
            moves.push(body);
            const from = `${body.bucketId}/${body.sourceKey}`;
            const to = `${body.destinationBucket}/${body.destinationKey}`;
            if (!storage.has(from)) return missing();
            storage.delete(from);
            storage.add(to);
            return Response.json({});
          }
          if (pathname === "/storage/v1/object/trash") {
            for (const prefix of body.prefixes as string[]) {
              deletes.push(prefix);
              storage.delete(`trash/${prefix}`);
            }
            return Response.json([]);
          }
          if (pathname.startsWith("/storage/v1/object/info/")) {
            if (infoStatusOverride) return new Response(null, { status: infoStatusOverride });
            const key = pathname.slice("/storage/v1/object/info/".length);
            return storage.has(key) ? Response.json({}) : missing();
          }
          throw new Error(`Unexpected request ${pathname}`);
        }),
      );

      return {
        storage,
        deletes,
        moves,
        setDonorPurging: () => {
          donorStatus = "purging";
        },
        setVerifyOnly: (objects: { bucket: string; path: string }[], infoStatus?: number) => {
          owner = "donor";
          donorStatus = "purged";
          verifyObjects = objects;
          infoStatusOverride = infoStatus;
        },
      };
    }

    // Ordering 1: restore sibling while donor is trashed -> bytes moved to live, unavailableFiles: 0.
    const o1 = sharedBackend();
    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: { trashId: sibId, skippedLinks: [], unavailableFiles: 0 },
    });
    expect(o1.storage.has(`${bucket}/${sharedPath}`)).toBe(true);
    expect(o1.deletes).toEqual([]);

    // Ordering 2a: purge donor while sibling trashed -> NO Storage DELETE; then restore sibling -> bytes moved from donor key!
    const o2a = sharedBackend();
    expect(await purgeTrashAction(donorId)).toEqual({
      ok: true,
      mode: "live",
      data: { purgedIds: [donorId], keptPaths: [donorKey] },
    });
    expect(o2a.deletes).toEqual([]);
    expect(o2a.storage.has(`trash/${donorKey}`)).toBe(true);
    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: { trashId: sibId, skippedLinks: [], unavailableFiles: 0 },
    });
    expect(o2a.storage.has(`${bucket}/${sharedPath}`)).toBe(true);

    // Ordering 2b: purge donor then ALSO purge sibling -> Storage DELETE issued for donor key!
    const o2b = sharedBackend();
    expect(await purgeTrashAction(donorId)).toMatchObject({ ok: true });
    expect(o2b.deletes).toEqual([]);
    expect(await purgeTrashAction(sibId)).toMatchObject({ ok: true });
    expect(o2b.deletes).toEqual([donorKey]);
    expect(o2b.storage.size).toBe(0);

    // Ordering 3: donor enters purging, sibling restores -> reclaims from purging donor, donor deletes nothing!
    const o3 = sharedBackend();
    o3.setDonorPurging();
    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: { trashId: sibId, skippedLinks: [], unavailableFiles: 0 },
    });
    expect(o3.storage.has(`${bucket}/${sharedPath}`)).toBe(true);
    expect(await purgeTrashAction(donorId)).toMatchObject({ ok: true });
    expect(o3.deletes).toEqual([]);

    // Honest restore reporting via verifyObjects: live exists -> 0, missing (404) -> 1, error (503) -> incomplete.
    const vExist = sharedBackend();
    vExist.storage.clear();
    vExist.storage.add(`${bucket}/${sharedPath}`);
    vExist.setVerifyOnly([{ bucket, path: sharedPath }]);
    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: { trashId: sibId, skippedLinks: [], unavailableFiles: 0 },
    });

    const vMissing = sharedBackend();
    vMissing.storage.clear();
    vMissing.setVerifyOnly([{ bucket, path: sharedPath }]);
    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: { trashId: sibId, skippedLinks: [], unavailableFiles: 1 },
    });

    const vError = sharedBackend();
    vError.storage.clear();
    vError.setVerifyOnly([{ bucket, path: sharedPath }], 503);
    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: {
        trashId: sibId,
        skippedLinks: [],
        unavailableFiles: 0,
        storageCleanupIncomplete: true,
      },
    });

    // Cross-kind verifyObjects: legacy_document survivor photo/doc + payment_submission qrUrl verify cleanly.
    const legPhoto = "events/00000000-0000-4000-8000-000000000211.jpg";
    const legDoc = "00000000-0000-4000-8000-000000000212.pdf";
    const qrPath = "payments/00000000-0000-4000-8000-000000000213.png";
    const crossKindStub = vi.fn(async (url: string) => {
      const pathname = new URL(url).pathname;
      if (pathname === "/rest/v1/rpc/admin_trash_restore") {
        return Response.json({
          trashId: sibId,
          kind: "legacy_document",
          objects: [],
          verifyObjects: [
            { bucket: "admin-public-media", path: legPhoto },
            { bucket: "council-documents", path: legDoc },
          ],
          skippedLinks: [],
        });
      }
      if (pathname === `/storage/v1/object/info/admin-public-media/${legPhoto}`)
        return Response.json({});
      if (pathname === `/storage/v1/object/info/council-documents/${legDoc}`) return missing();
      throw new Error(`Unexpected request ${pathname}`);
    });
    vi.stubGlobal("fetch", crossKindStub);
    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: { trashId: sibId, skippedLinks: [], unavailableFiles: 1 },
    });

    const qrStub = vi.fn(async (url: string) => {
      const pathname = new URL(url).pathname;
      if (pathname === "/rest/v1/rpc/admin_trash_restore") {
        return Response.json({
          trashId: sibId,
          kind: "payment_submission",
          objects: [],
          verifyObjects: [{ bucket: "admin-public-media", path: qrPath }],
          skippedLinks: [],
        });
      }
      if (pathname === `/storage/v1/object/info/admin-public-media/${qrPath}`) return missing();
      throw new Error(`Unexpected request ${pathname}`);
    });
    vi.stubGlobal("fetch", qrStub);
    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: { trashId: sibId, skippedLinks: [], unavailableFiles: 1 },
    });
  });

  it("enforces sandbox parity for confirmed Empty Trash, shared-attachment retention, and honest missing-file reporting", async () => {
    const sandboxGlobal = globalThis as typeof globalThis & {
      fteAdminTrash?: Map<string, unknown>;
      fteAdminTrashConfirmations?: Map<string, unknown>;
    };
    sandboxGlobal.fteAdminTrash?.clear();
    sandboxGlobal.fteAdminTrashConfirmations?.clear();

    const restoredRefs: string[] = [];
    const sharedRef = `council-documents/00000000-0000-4000-8000-000000000301.pdf`;
    const missingRef = `council-documents/00000000-0000-4000-8000-000000000302.pdf`;

    const captureSib = new SandboxTrashCapture();
    captureSib.media.add(sharedRef);
    const sibId = addSandboxTrash(
      {
        kind: "uploaded_document",
        rootId: "sib",
        label: "Sib",
        actor: "AdminA",
        reason: "Reason for sib",
      },
      captureSib,
      [],
      [],
    );

    const captureDonor = new SandboxTrashCapture();
    captureDonor.media.add(sharedRef);
    const donorId = addSandboxTrash(
      {
        kind: "uploaded_document",
        rootId: "donor",
        label: "Donor",
        actor: "AdminA",
        reason: "Reason for donor",
      },
      captureDonor,
      [{ reference: sharedRef, restore: () => void restoredRefs.push(sharedRef) }],
      [],
    );

    // Purging donor transfers shared bytes to restorable sibling and surfaces keptPaths!
    expect(purgeSandboxTrashDetailed(donorId)).toEqual({
      purgedIds: [donorId],
      keptPaths: [sharedRef],
    });
    expect(await restoreSandboxTrash(sibId, "AdminA")).toEqual({
      ok: true,
      mode: "sandbox",
      data: { trashId: sibId, skippedLinks: [], unavailableFiles: 0 },
    });
    expect(restoredRefs).toEqual([sharedRef]);

    // Honest missing-file reporting in sandbox for both uploaded_document and payment_submission qrUrl.
    const captureMissing = new SandboxTrashCapture();
    captureMissing.media.add(missingRef);
    const missingId = addSandboxTrash(
      {
        kind: "uploaded_document",
        rootId: "miss",
        label: "Miss",
        actor: "AdminA",
        reason: "Reason for miss",
      },
      captureMissing,
      [],
      [],
    );
    expect(await restoreSandboxTrash(missingId, "AdminA")).toEqual({
      ok: true,
      mode: "sandbox",
      data: {
        trashId: missingId,
        skippedLinks: [],
        unavailableFiles: 1,
        storageCleanupIncomplete: true,
      },
    });
    const missingQr = "/api/sandbox/admin-media/payments/00000000-0000-4000-8000-000000000303.png";
    const captureMissingQr = new SandboxTrashCapture();
    captureMissingQr.media.add(missingQr);
    const missingQrId = addSandboxTrash(
      {
        kind: "payment_submission",
        rootId: "miss-qr",
        label: "Miss QR",
        actor: "AdminA",
        reason: "Reason for miss qr",
      },
      captureMissingQr,
      [],
      [],
    );
    expect(await restoreSandboxTrash(missingQrId, "AdminA")).toEqual({
      ok: true,
      mode: "sandbox",
      data: {
        trashId: missingQrId,
        skippedLinks: [],
        unavailableFiles: 1,
        storageCleanupIncomplete: true,
      },
    });

    // Confirmed Empty Trash in sandbox: 201 items -> cap 200, arrival untouched, foreign actor blocked, idempotent retry.
    sandboxGlobal.fteAdminTrash?.clear();
    sandboxGlobal.fteAdminTrashConfirmations?.clear();
    for (let i = 0; i < 201; i++) {
      addSandboxTrash(
        {
          kind: "message",
          rootId: `m-${i}`,
          label: `Msg ${i}`,
          actor: "AdminA",
          reason: "Bulk test reason",
        },
        new SandboxTrashCapture(),
        [],
        [],
      );
    }
    const prep = prepareSandboxEmptyTrash("AdminA");
    expect(prep.confirmationId).toEqual(expect.any(String));
    expect(prep.itemCount).toBe(200);
    expect(prep.totalEligible).toBe(201);
    expect(prep.hasMore).toBe(true);

    const arrived = addSandboxTrash(
      {
        kind: "message",
        rootId: "arrived",
        label: "Arrived",
        actor: "AdminA",
        reason: "Arrived later",
      },
      new SandboxTrashCapture(),
      [],
      [],
    );
    expect(emptySandboxTrash(prep.confirmationId!, "AdminB")).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
    const first = emptySandboxTrash(prep.confirmationId!, "AdminA");
    expect(first).toMatchObject({ ok: true, data: { purgedIds: prep.itemIds } });
    // Retry returns same receipt without touching arrived or #201.
    expect(emptySandboxTrash(prep.confirmationId!, "AdminA")).toEqual(first);
    expect(await restoreSandboxTrash(arrived, "AdminA")).toMatchObject({ ok: true });

    // Restore + arrival swap fails closed.
    const prep2 = prepareSandboxEmptyTrash("AdminA");
    expect(prep2.itemCount).toBe(1);
    await restoreSandboxTrash(prep2.itemIds[0]!, "AdminA");
    addSandboxTrash(
      { kind: "message", rootId: "swap", label: "Swap", actor: "AdminA", reason: "Swap reason" },
      new SandboxTrashCapture(),
      [],
      [],
    );
    expect(emptySandboxTrash(prep2.confirmationId!, "AdminA")).toMatchObject({
      ok: false,
      error: { code: "conflict" },
    });
  });

  it("marks restore incomplete when admin_trash_object_state keeps a document return_pending", async () => {
    const donorId = "00000000-0000-4000-8000-000000000401";
    const sibId = "00000000-0000-4000-8000-000000000402";
    const docPath = "00000000-0000-4000-8000-000000000403.pdf";
    const donorKey = `${donorId}/${bucket}/${docPath}`;
    const lease = "00000000-0000-4000-8000-000000000404";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const pathname = new URL(url).pathname;
        if (pathname === "/rest/v1/rpc/admin_trash_restore") {
          return Response.json({
            trashId: sibId,
            kind: "uploaded_document",
            objects: [
              {
                bucket,
                path: docPath,
                trash_path: donorKey,
                source_trash_id: donorId,
                state: "return_pending",
              },
            ],
            skippedLinks: [],
          });
        }
        if (pathname === "/rest/v1/rpc/admin_trash_claim_storage") {
          return Response.json({
            lease,
            kind: "uploaded_document",
            keptPaths: [],
            objects: [
              {
                bucket,
                path: docPath,
                trash_path: donorKey,
                source_trash_id: donorId,
                state: "return_pending",
              },
            ],
          });
        }
        if (pathname === "/storage/v1/object/move") {
          return Response.json({});
        }
        if (pathname === "/rest/v1/rpc/admin_trash_object_state") {
          // Simulate track_document_returns reverting state back to return_pending on hold mismatch.
          return Response.json({
            trashId: sibId,
            objects: [
              {
                bucket,
                path: docPath,
                trash_path: donorKey,
                source_trash_id: donorId,
                state: "return_pending",
              },
            ],
          });
        }
        throw new Error(`Unexpected request ${pathname}`);
      }),
    );

    expect(await restoreTrashAction(sibId)).toEqual({
      ok: true,
      mode: "live",
      data: {
        trashId: sibId,
        skippedLinks: [],
        unavailableFiles: 0,
        storageCleanupIncomplete: true,
      },
    });
  });
});
