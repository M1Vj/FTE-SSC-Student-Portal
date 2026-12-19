import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateAfterTrashRestore } from "@/server/admin/revalidate";
import { trashRpc } from "@/server/admin/trash-rpc";
import { processTrashStorage, purgeLiveTrash } from "@/server/admin/trash-storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (
    !secret ||
    !timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const deadline = Date.now() + 30_000;
    const { purgedIds, incomplete, keptPaths } = await purgeLiveTrash(null, false, deadline);
    let storageIncomplete = incomplete;
    for (const item of await trashRpc("admin_trash_pending_objects", { p_limit: 20 })) {
      if (Date.now() >= deadline) {
        storageIncomplete = true;
        break;
      }
      const result = await processTrashStorage(
        item.trashId,
        item.status,
        item.kind,
        deadline,
      ).catch(() => ({ incomplete: true }));
      storageIncomplete ||= result.incomplete;
      if (item.status === "restored") revalidateAfterTrashRestore(item.kind, "route");
    }
    return Response.json(
      { purged: purgedIds.length, kept: keptPaths.length, storageIncomplete },
      {
        status: storageIncomplete ? 503 : 200,
      },
    );
  } catch {
    return Response.json({ error: "Trash maintenance could not be verified." }, { status: 503 });
  }
}
