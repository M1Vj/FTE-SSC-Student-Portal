import "server-only";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  isOfficerPortraitPath,
  MIN_OFFICER_PHOTO_SIDE,
  photoDimensions,
  photoType,
} from "@/domain/officer-portrait";
import type { AdminOfficer } from "@/domain/admin-data";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { readServiceRoleKey } from "@/lib/supabase/service-role";
import type { AdminStore, MutationCtx } from "./store";
import { fail, ok, type AdminResult } from "./result";

function diskPath(path: string): string {
  const scope = createHash("sha256").update(process.cwd()).digest("hex").slice(0, 16);
  return join(tmpdir(), "fte-officer-portraits", scope, path);
}

export function portraitUrl(path: unknown, officerId: string, sandbox = false): string | undefined {
  if (!isOfficerPortraitPath(path, officerId)) return undefined;
  if (path.startsWith("/images/")) return path;
  if (sandbox) return `/api/sandbox/officer-portraits/${path.slice("officer-portraits/".length)}`;
  const env = getSupabaseEnv();
  return env ? `${env.url.replace(/\/+$/, "")}/storage/v1/object/public/${path}` : undefined;
}

export function officerWithPortrait(officer: AdminOfficer, sandbox: boolean): AdminOfficer {
  return { ...officer, portraitPath: portraitUrl(officer.portraitPath, officer.id, sandbox) };
}

async function storage(
  path: string,
  mode: "sandbox" | "live",
  bytes?: Uint8Array,
  mime?: string,
): Promise<boolean> {
  if (mode === "sandbox") {
    if (bytes) {
      await mkdir(dirname(diskPath(path)), { recursive: true });
      await writeFile(diskPath(path), bytes, { flag: "wx", mode: 0o600 });
    } else {
      await unlink(diskPath(path)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    return true;
  }
  const env = getSupabaseEnv();
  const key = readServiceRoleKey();
  if (!env || !key) return false;
  const response = await fetch(
    `${env.url.replace(/\/+$/, "")}/storage/v1/object/${bytes ? path : "officer-portraits"}`,
    {
      method: bytes ? "POST" : "DELETE",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": bytes ? mime! : "application/json",
      },
      body: bytes
        ? new Blob([Uint8Array.from(bytes)], { type: mime })
        : JSON.stringify({ prefixes: [path.slice("officer-portraits/".length)] }),
      cache: "no-store",
      redirect: "error",
    },
  );
  return response.ok || (!bytes && response.status === 404);
}

export async function takeSandboxOfficerPortrait(path: string) {
  const reference = `officer-portraits/${path}`;
  const bytes = await readSandboxPortrait(reference);
  if (!bytes) return;
  await storage(reference, "sandbox");
  return async () => {
    await storage(reference, "sandbox", bytes);
  };
}

export async function readSandboxPortrait(path: string): Promise<Uint8Array | null> {
  const id = path.split("/")[1] ?? "";
  if (!path.startsWith("officer-portraits/") || !isOfficerPortraitPath(path, id)) return null;
  try {
    return Uint8Array.from(await readFile(diskPath(path)));
  } catch {
    return null;
  }
}

export async function saveOfficerPhoto(
  store: AdminStore,
  id: string,
  bytes: Uint8Array | null,
  ctx: MutationCtx,
): Promise<AdminResult<AdminOfficer>> {
  const officer = (await store.listOfficers()).find((row) => row.id === id);
  if (!officer) return fail("not_found", "Officer was not found.");
  const old = officer.portraitPath ?? null;
  const type = bytes ? photoType(bytes) : null;
  if (bytes && !type)
    return fail("invalid_input", "Choose a JPG, PNG or WebP photo.", {
      photo: "Choose a JPG, PNG or WebP photo.",
    });
  if (bytes) {
    const size = photoDimensions(bytes);
    if (!size)
      return fail("invalid_input", "Photo dimensions could not be read.", {
        photo: "Choose a readable JPG, PNG or WebP photo.",
      });
    const { width, height } = size;
    if (
      Math.abs(width - height) * 100 > height ||
      Math.min(width, height) < MIN_OFFICER_PHOTO_SIDE ||
      Math.max(width, height) > 2048
    )
      return fail("invalid_input", "Crop the photo before saving.", {
        photo: "Choose a square crop between 200 and 2048 pixels per side.",
      });
  }
  const path = type ? `officer-portraits/${id}/${randomUUID()}.${type.ext}` : null;
  if (path && !isOfficerPortraitPath(path, id))
    return fail("invalid_input", "Officer ID is invalid.");
  try {
    if (path && !(await storage(path, store.mode, bytes!, type!.mime)))
      return fail("upstream_error", "Photo could not be uploaded. Try again.");
    const result = await store.setOfficerPortrait(id, path, old, ctx);
    if (!result.ok) {
      if (path && !result.error.mutationApplied) await storage(path, store.mode).catch(() => false);
      return result;
    }
    if (old?.startsWith("officer-portraits/") && isOfficerPortraitPath(old, id)) {
      const deleted = await storage(old, store.mode).catch(() => false);
      if (!deleted) {
        return ok(store.mode, {
          ...officerWithPortrait(result.data, store.mode === "sandbox"),
          photoCleanupWarning: true,
        });
      }
    }
    return ok(store.mode, officerWithPortrait(result.data, store.mode === "sandbox"));
  } catch {
    return fail("upstream_error", "Photo could not be saved. Refresh before retrying.");
  }
}
