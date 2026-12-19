import { sandboxDocumentResponse } from "@/server/admin/document-storage";

export async function GET(request: Request, { params }: { params: Promise<{ filename: string }> }) {
  return sandboxDocumentResponse((await params).filename, new URL(request.url));
}
