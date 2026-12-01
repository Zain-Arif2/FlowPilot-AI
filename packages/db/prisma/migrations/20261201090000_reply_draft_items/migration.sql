-- Prisma 6.19 cannot represent the partial index below in schema.prisma.
-- Keep ReplyDraft_legacy_file_key in future migrations to preserve uniqueness
-- for legacy rows whose complaintItemId is NULL.
ALTER TABLE "ReplyDraft"
  ADD COLUMN IF NOT EXISTS "complaintItemId" VARCHAR(80);

ALTER TABLE "ReplyDraft"
  DROP CONSTRAINT "ReplyDraft_workspaceId_analysisId_complaintSourceId_key";

ALTER TABLE "ReplyDraft"
  ADD CONSTRAINT "ReplyDraft_item_key"
  UNIQUE ("workspaceId", "analysisId", "complaintSourceId", "complaintItemId");

CREATE UNIQUE INDEX "ReplyDraft_legacy_file_key"
  ON "ReplyDraft" ("workspaceId", "analysisId", "complaintSourceId")
  WHERE "complaintItemId" IS NULL;
