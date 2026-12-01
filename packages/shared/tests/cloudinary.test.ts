import { afterEach, describe, expect, it, vi } from "vitest";
import { v2 as cloudinary } from "cloudinary";
import {
  CloudinaryStorageError,
  createCloudinaryStorage,
  createDocumentSourcePublicId,
  DEFAULT_CLOUDINARY_SIGNED_URL_TTL_SECONDS,
} from "../src/storage/cloudinary.js";

const workspaceId = "00000000-0000-4000-8000-000000000001";
const documentId = "00000000-0000-4000-8000-000000000002";
const reference = {
  publicId: `flowpilot/workspaces/${workspaceId}/documents/${documentId}/text/faq.txt`,
  resourceType: "raw" as const,
  deliveryType: "authenticated" as const,
  format: "txt",
};
const config = {
  cloudName: "test-cloud",
  apiKey: "test-key",
  apiSecret: "test-secret",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("private Cloudinary storage", () => {
  it("generates unique workspace/document-scoped public IDs without original names", () => {
    const first = createDocumentSourcePublicId({
      workspaceId,
      documentId,
      extension: "pdf",
    });
    const second = createDocumentSourcePublicId({
      workspaceId,
      documentId,
      extension: "pdf",
    });

    expect(first).toMatch(
      new RegExp(
        `^flowpilot/workspaces/${workspaceId}/documents/${documentId}/source/[0-9a-f-]+\\.pdf$`,
      ),
    );
    expect(first).not.toContain("original.pdf");
    expect(first).not.toBe(second);
    expect(DEFAULT_CLOUDINARY_SIGNED_URL_TTL_SECONDS).toBe(300);
  });

  it("uses an authenticated expiring Cloudinary URL for each private download", async () => {
    const signedUrl = "https://private.invalid/signed-download";
    const privateDownload = vi
      .spyOn(cloudinary.utils, "private_download_url")
      .mockReturnValue(signedUrl);
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response(Uint8Array.from([1, 2, 3]), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const storage = createCloudinaryStorage(config);
    const generatedAt = Math.floor(Date.now() / 1_000);

    await expect(storage.downloadAsset(reference, 120)).resolves.toEqual(
      Uint8Array.from([1, 2, 3]),
    );

    expect(privateDownload).toHaveBeenCalledWith(
      reference.publicId.slice(0, -".txt".length),
      "txt",
      expect.objectContaining({
        resource_type: "raw",
        type: "authenticated",
        attachment: false,
      }),
    );
    const signedOptions = privateDownload.mock.calls[0]?.[2];
    expect(signedOptions?.expires_at).toBeGreaterThanOrEqual(generatedAt + 120);
    expect(signedOptions?.expires_at).toBeLessThanOrEqual(
      Math.floor(Date.now() / 1_000) + 120,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      signedUrl,
      expect.objectContaining({ method: "GET", redirect: "follow" }),
    );

    fetchMock.mockRejectedValue(new Error("private-cloudinary-response"));
    const failure = await storage.downloadAsset(reference, 120).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(CloudinaryStorageError);
    expect(failure).toMatchObject({
      code: "STORAGE_UNAVAILABLE",
      message: "Private document storage is temporarily unavailable.",
    });
    expect(String(failure)).not.toContain("private-cloudinary-response");
  });

  it("makes private asset deletion idempotent and redacts Cloudinary errors", async () => {
    const destroy = vi
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValue({ result: "not found" });
    const storage = createCloudinaryStorage(config);

    await expect(storage.deleteAsset(reference)).resolves.toBeUndefined();
    expect(destroy).toHaveBeenCalledWith(
      reference.publicId,
      expect.objectContaining({
        resource_type: "raw",
        type: "authenticated",
        invalidate: true,
      }),
    );

    destroy.mockRejectedValue(new Error("private-cloudinary-secret"));
    const failure = await storage.deleteAsset(reference).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(CloudinaryStorageError);
    expect(failure).toMatchObject({
      code: "STORAGE_UNAVAILABLE",
      message: "Private document storage is temporarily unavailable.",
    });
    expect(String(failure)).not.toContain("private-cloudinary-secret");
  });
});
