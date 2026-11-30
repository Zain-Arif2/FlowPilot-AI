import { describe, expect, it } from "vitest";
import {
  DOCUMENT_MAX_BYTES,
  DocumentSchema,
  DocumentUploadRequestSchema,
} from "../src/index.js";

describe("document upload limit", () => {
  it("accepts exactly 4,000,000 bytes and rejects a larger document", () => {
    const request = {
      filename: "complaint.txt",
      mediaType: "text/plain",
      byteSize: DOCUMENT_MAX_BYTES,
    };

    expect(DocumentUploadRequestSchema.safeParse(request).success).toBe(true);
    expect(
      DocumentUploadRequestSchema.safeParse({
        ...request,
        byteSize: DOCUMENT_MAX_BYTES + 1,
      }).success,
    ).toBe(false);
    expect(
      DocumentSchema.safeParse({
        id: "00000000-0000-4000-8000-000000000001",
        status: "ready",
        filename: request.filename,
        mediaType: request.mediaType,
        byteSize: DOCUMENT_MAX_BYTES + 1,
        createdAt: "2026-01-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});
