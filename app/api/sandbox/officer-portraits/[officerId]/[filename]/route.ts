import { getDataMode } from "@/server/admin/data-mode";
import { readSandboxPortrait } from "@/server/admin/officer-portraits";
import { photoType } from "@/domain/officer-portrait";

export async function GET(
  _request: Request,
  context: { params: Promise<{ officerId: string; filename: string }> },
) {
  if (process.env.NODE_ENV !== "development" || getDataMode() !== "sandbox")
    return new Response(null, { status: 404 });
  const { officerId, filename } = await context.params;
  const bytes = await readSandboxPortrait(`officer-portraits/${officerId}/${filename}`);
  const type = bytes ? photoType(bytes) : null;
  if (!bytes || !type) return new Response(null, { status: 404 });
  return new Response(Uint8Array.from(bytes), {
    headers: {
      "Content-Type": type.mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
