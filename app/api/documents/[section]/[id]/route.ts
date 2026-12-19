import { DOCUMENT_ID } from "@/domain/document-uploads";
import { signDocument } from "@/server/admin/document-storage";
import { publicUploadedDocuments } from "@/server/admin/document-uploads";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ section: string; id: string }> },
) {
  const { section, id } = await params;
  if (
    (section !== "projects" && section !== "finances" && section !== "meetings") ||
    !DOCUMENT_ID.test(id)
  )
    return new Response(null, { status: 404, headers });
  try {
    const [document] = await publicUploadedDocuments(section, { id });
    if (!document) return new Response(null, { status: 404, headers });
    return new Response(null, {
      status: 307,
      headers: { ...headers, Location: await signDocument(document) },
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
