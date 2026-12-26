import { DOCUMENT_ID } from "@/domain/document-uploads";
import { documentDownloadFailure, DocumentError } from "@/server/admin/document-storage";
import { publicUploadedDocuments, signUploadedDocument } from "@/server/admin/document-uploads";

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
    return documentDownloadFailure(404);
  try {
    const readEligible = async () => (await publicUploadedDocuments(section, { id }))[0];
    const document = await readEligible();
    if (!document) return documentDownloadFailure(404);
    return new Response(null, {
      status: 307,
      headers: { ...headers, Location: await signUploadedDocument(document, readEligible) },
    });
  } catch (error) {
    if (error instanceof DocumentError && error.code === "not_found")
      return documentDownloadFailure(404);
    return documentDownloadFailure(503);
  }
}
