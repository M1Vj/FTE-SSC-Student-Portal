import { adminErrorStatus } from "@/server/admin/result";
import { DocumentError, readDocumentChunk } from "@/server/admin/document-storage";
import { acceptDocumentPart } from "@/server/admin/document-staging";
import { getAdminAccess } from "@/server/admin/permissions";
import {
  documentUploadScope,
  guardDocuments,
  listDocuments,
  parseDocumentParent,
  saveDocument,
} from "@/server/admin/document-uploads";

const headers = { "Cache-Control": "private, no-store" };

function failureResponse(error: unknown, message: string) {
  const failure =
    error instanceof DocumentError ? error : new DocumentError(message, "upstream_error");
  return Response.json(
    { ok: false, error: { message: failure.message, code: failure.code } },
    { status: adminErrorStatus(failure.code), headers },
  );
}

export async function GET(request: Request) {
  const access = await getAdminAccess();
  try {
    const params = new URL(request.url).searchParams;
    const parent = parseDocumentParent(params.get("section"), params.get("parent"));
    if (!access.sections.includes(parent.section))
      throw new DocumentError("This section is not available to your account.", "forbidden");
    return Response.json(
      { ok: true, data: await listDocuments(await documentUploadScope(parent, params)) },
      { headers },
    );
  } catch (error) {
    return failureResponse(error, "Documents could not be loaded. Try again.");
  }
}

export async function POST(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const parent = parseDocumentParent(params.get("section"), params.get("parent"));
    const guard = await guardDocuments(parent.section);
    if (!guard.ok)
      return Response.json(guard, { status: adminErrorStatus(guard.error.code), headers });
    const name = params.get("name");
    if (!name || name.length > 1024)
      throw new DocumentError("The file name is invalid.", "invalid_input");
    const scope = await documentUploadScope(parent, params);
    const { token, upload } = await acceptDocumentPart(
      params,
      scope,
      name,
      guard.data.actor,
      await readDocumentChunk(request),
    );
    if (!upload) return Response.json({ ok: true }, { status: 202, headers });
    const document = await saveDocument(scope, name, upload, guard.data, token);
    return Response.json({ ok: true, data: document }, { status: 201, headers });
  } catch (error) {
    return failureResponse(error, "The file could not be uploaded. Try again.");
  }
}
