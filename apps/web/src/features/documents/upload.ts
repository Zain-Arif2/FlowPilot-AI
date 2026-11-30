import {
  DocumentSchema,
  DocumentUploadIntentSchema,
  DOCUMENT_MAX_BYTES,
  type DocumentDto,
} from "@flowpilot/shared";
import { apiRequest } from "../../lib/api.js";

export function mediaTypeFor(file: File): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (file.type === "application/pdf" || extension === "pdf") {
    return "application/pdf";
  }
  if (
    file.type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    extension === "docx"
  ) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (file.type === "text/plain" || extension === "txt") {
    return "text/plain";
  }
  return null;
}

export async function uploadWorkspaceDocument(
  workspaceId: string,
  file: File,
): Promise<DocumentDto> {
  const mediaType = mediaTypeFor(file);
  if (!mediaType) throw new Error("Choose a PDF, DOCX, or TXT file.");
  if (file.size < 1) throw new Error("Choose a file that contains at least 1 byte.");
  if (file.size > DOCUMENT_MAX_BYTES) {
    throw new Error("This file exceeds the 4 MB upload limit.");
  }

  const base = `/workspaces/${encodeURIComponent(workspaceId)}`;
  const intent = await apiRequest(
    `${base}/documents`,
    DocumentUploadIntentSchema,
    {
      method: "POST",
      body: { filename: file.name, mediaType, byteSize: file.size },
    },
  );
  const uploaded = await fetch(intent.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": mediaType },
    body: file,
  });
  if (!uploaded.ok) {
    throw new Error("The private document upload could not be completed.");
  }
  return apiRequest(
    `${base}/documents/${encodeURIComponent(intent.document.id)}/complete`,
    DocumentSchema,
    { method: "POST" },
  );
}
