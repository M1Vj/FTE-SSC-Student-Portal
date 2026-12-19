import { readSandboxPublicMedia } from "@/server/admin/public-media";
import { photoType } from "@/domain/officer-portrait";

export async function GET(
  _request: Request,
  context: { params: Promise<{ section: string; filename: string }> },
) {
  const { section, filename } = await context.params;
  const bytes = await readSandboxPublicMedia(`${section}/${filename}`);
  const type = bytes && photoType(bytes);
  if (!bytes || !type) return new Response(null, { status: 404 });
  // Copy into an ArrayBuffer-backed view accepted by the DOM BodyInit type.
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": type.mime,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
